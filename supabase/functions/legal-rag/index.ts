import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireUser } from '../_shared/auth.ts';
import { assertGeminiOk, isRateLimitError, rateLimitResponse } from '../_shared/gemini.ts';

const GEMINI_KEY = Deno.env.get('GEMINI_KEY')!;
const MODEL = 'gemini-2.5-flash';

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

// ── 3단계: Gemini로 법령 답변 생성 ──────────────────────────────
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
    const { question } = await req.json();
    if (!question) throw new Error('질문이 없습니다.');

    const [context, lawInterp] = await Promise.all([
      searchDocs(question),
      fetchLawInterpretation(question),
    ]);
    const enrichedContext = lawInterp
      ? `${context}\n\n=== 농식품부 법령해석 ===\n${lawInterp}`
      : context;
    const answer = await generateAnswer(question, enrichedContext);

    return new Response(JSON.stringify({ answer, context: enrichedContext }), {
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
