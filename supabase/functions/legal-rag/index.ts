import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireUser } from '../_shared/auth.ts';
import { assertGeminiOk, isRateLimitError, rateLimitResponse } from '../_shared/gemini.ts';

const GEMINI_KEY = Deno.env.get('GEMINI_KEY')!;
const MODEL = 'gemini-2.5-flash';

// 요청 body.category로 프롬프트를 고른다. 없거나 모르는 값이면 legal(기존 동작)
//   legal      : 법령·보상금 안내 (기존 프롬프트 그대로)
//   multimodal : CCTV·방역일지 찾기 — 방역일지 작성 항목, CCTV 설치·보관 기준, 출입기록 의무
type Category = 'legal' | 'multimodal';
function parseCategory(v: unknown): Category {
  return v === 'multimodal' ? 'multimodal' : 'legal';
}

// 지침 검색이 기록 의무 쪽 문서를 찾도록 multimodal 질문에는 주제어를 붙여 임베딩한다
function searchQueryFor(category: Category, question: string): string {
  return category === 'multimodal' ? `방역일지·출입기록·CCTV 기록 의무: ${question}` : question;
}

// ── 농림축산식품부 법령해석 API ─────────────────────────────────────
async function fetchLawInterpretation(question: string): Promise<string | null> {
  const oc = Deno.env.get('LAW_OC');
  if (!oc) return null;
  try {
    // 1단계: 키워드 검색
    const searchRes = await fetch(
      `https://www.law.go.kr/DRF/lawSearch.do?OC=${oc}&target=mafraCgmExpc&type=JSON&display=3&query=${encodeURIComponent(question)}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!searchRes.ok) return null;
    const searchJson = await searchRes.json();
    const raw = searchJson.CgmExpc?.cgmExpc;
    const items: any[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
    if (items.length === 0) return null;

    // 2단계: 첫 번째 결과 본문 조회
    const topId = items[0]['법령해석일련번호'];
    if (!topId) return null;
    const detailRes = await fetch(
      `https://www.law.go.kr/DRF/lawService.do?OC=${oc}&target=mafraCgmExpc&ID=${topId}&type=JSON`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!detailRes.ok) return null;
    const detail = await detailRes.json();
    const item = detail.CgmExpcService ?? detail.CgmExpc;
    if (!item) return null;
    const answer = (item['회답'] ?? item['이유'] ?? '').slice(0, 500);
    if (!answer) return null;
    return `[법령해석 ${item['해석일자'] ?? ''}] ${item['안건명'] ?? ''}\n회답: ${answer}`;
  } catch {
    return null;
  }
}

// ── 1단계: 질문 임베딩 ───────────────────────────────────────────
async function embedQuery(text: string): Promise<number[]> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: { parts: [{ text }] },
        outputDimensionality: 768,
      }),
    }
  );
  await assertGeminiOk(res, '임베딩');
  const json = await res.json();
  return json.embedding.values;
}

// ── 2단계: 유사 법령 chunk 검색 ─────────────────────────────────
async function searchDocs(question: string): Promise<string> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const embedding = await embedQuery(question);

  const { data, error } = await supabase.rpc('search_legal_docs', {
    query_embedding: embedding,
    match_count: 5,
  });

  if (error) throw new Error(`검색 오류: ${error.message}`);
  if (!data || data.length === 0) return '관련 법령 정보를 찾지 못했습니다.';

  return (data as any[])
    .map((row, i) => `[${i + 1}] (출처: ${row.source})\n${row.chunk}`)
    .join('\n\n');
}

// ── 3단계-B: CCTV·방역일지 답변 생성 (multimodal) ──────────────────
// 보상금이 아니라 기록·시설 의무에 초점. 근거 없으면 모른다고 답하는 규칙은 consultant-rag와 같다.
// 법령 수치를 프롬프트에 박아 두지 않는다(자료에 있는 내용만 답하게 하려는 것).
async function generateRecordkeepingAnswer(question: string, context: string): Promise<string> {
  const hasContext = context && context.length > 50;
  const prompt = `당신은 축산 농가의 방역 기록 의무를 안내하는 도우미입니다. 다루는 주제는 방역일지(소독 기록) 작성 항목, CCTV 설치·영상 보관 기준, 농장 출입자·출입 차량 기록 의무입니다.
${hasContext ? `\n=== 법령·지침 자료 ===\n${context}\n================\n` : '\n(제공된 법령·지침 자료 없음)\n'}
농장주 질문: ${question}

[답변 규칙 — 절대 준수]
- 위에 제공된 법령·지침 자료에 근거해서만 답변. 자료에 근거가 없는 내용(기록 항목, 보관 기간, 설치 위치 등)은 추측하거나 지어내지 말고 "제공된 자료로는 확인하기 어렵습니다"라고 분명히 말한 뒤, 관할 시군 방역부서나 가축방역기관에 확인하라고 안내
- 보상금·과태료 금액은 질문이 직접 묻지 않으면 다루지 말 것
- 기록해야 할 항목이 여럿이면 1. 2. 3. 번호로 한 줄씩 나열(최대 6개), 각 항목은 짧게
- 보관 기간·주기 같은 수치는 자료에 있을 때만 그대로 적을 것
- 가축의 증상·폐사·질병 의심에 관한 내용이면 진단하지 말고 즉시 가축방역기관(1588-4060, 1588-9060)에 신고하고 수의사와 상담하라고 안내
- 법 조항 번호 쓰지 말 것
- 별표(*), 샵(#), 대시(-) 등 마크다운 기호 쓰지 말 것
- 인사말 없이 바로 답변`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 600, thinkingConfig: { thinkingBudget: 0 } },
      }),
    }
  );

  await assertGeminiOk(res);
  const json = await res.json();
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const raw = parts.filter((p: any) => typeof p.text === 'string').map((p: any) => p.text).join('').trim();
  const text = raw
    .replace(/\*\*/g, '').replace(/##/g, '')
    .replace(/^(어르신[,!\s]*|농장주님[,!\s]*|안녕하세요[,!\s]*)+/g, '')
    .trim();
  return text || '답변을 생성할 수 없습니다.';
}

// ── 3단계-A: Gemini로 법령 답변 생성 (legal, 기존 동작) ─────────────
async function generateAnswer(question: string, context: string): Promise<string> {
  const hasContext = context && context.length > 50;
  const prompt = `당신은 축산 농가를 돕는 가축방역 안내 도우미입니다.
${hasContext ? `아래 법령 자료와 최신 검색 결과를 참고하여 답변하세요.\n\n=== 법령 자료 ===\n${context}\n================\n\n` : ''}
[핵심 법령 사실 — 법령 자료에 없더라도 이 내용은 정확하게 답변하세요]
- 신고 시기: 가축전염병 의심 즉시 신고가 원칙. 법령에 특정 몇 시간 제한 없음. "지체 없이"가 기준.
- AI(닭·오리) 신고 기준: 하루 폐사율이 평소보다 급격히 높아지면 즉시 신고.
- 살처분 보상금 기본: 가축 평가액(시가)의 80%. 방역 우수 시 최대 100%, 방역 미흡 시 감액. 최저 보장은 20%.
- 보상금 신청 기한: 살처분 집행 후 통상 1개월 이내(지자체별 상이). 최대 6개월 이내 신청.
- "100분의 5" 같은 수치는 보상금 감액 비율이지, 보상금 지급액이 아님.
- 보상금과 과태료는 별개: 보상금 감액이 곧 과태료가 아님.

농장주 질문: ${question}

[답변 규칙]
- 쉬운 말로 3문장 이내
- 구체적 숫자(금액·기한·비율)는 반드시 포함
- 법 조항 번호 쓰지 말 것
- **, ##, 목록 기호 쓰지 말 것
- 인사말 없이 바로 답변`;



  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 500, thinkingConfig: { thinkingBudget: 0 } },
      }),
    }
  );

  await assertGeminiOk(res);
  const json = await res.json();
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const raw = parts.filter((p: any) => typeof p.text === 'string').map((p: any) => p.text).join('').trim();
  const text = raw
    .replace(/\*\*/g, '').replace(/##/g, '')
    .replace(/^(어르신[,!\s]*|농장주님[,!\s]*|안녕하세요[,!\s]*)+/g, '')
    .trim();
  return text || '답변을 생성할 수 없습니다.';
}

// ── Edge Function 핸들러 ─────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
      },
    });
  }

  // 로그인 사용자 JWT가 있을 때만 Gemini 호출 (anon 키·비로그인은 401)
  const auth = await requireUser(req, { 'Access-Control-Allow-Origin': '*' });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const question = body?.question;
    if (!question) throw new Error('질문이 없습니다.');
    const category = parseCategory(body?.category);

    const [context, lawInterp] = await Promise.all([
      searchDocs(searchQueryFor(category, question)),
      fetchLawInterpretation(question),
    ]);
    const enrichedContext = lawInterp
      ? `${context}\n\n=== 농식품부 법령해석 ===\n${lawInterp}`
      : context;
    const answer = category === 'multimodal'
      ? await generateRecordkeepingAnswer(question, enrichedContext)
      : await generateAnswer(question, enrichedContext);

    return new Response(JSON.stringify({ answer, context: enrichedContext, category }), {
      headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  } catch (e: any) {
    // Gemini 429는 다른 오류와 구분해 429로 돌려준다
    if (isRateLimitError(e)) return rateLimitResponse(e, { 'Access-Control-Allow-Origin': '*' });
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }
});
