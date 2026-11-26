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
    const searchRes = await fetch(
      `https://www.law.go.kr/DRF/lawSearch.do?OC=${oc}&target=mafraCgmExpc&type=JSON&display=3&query=${encodeURIComponent(question)}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!searchRes.ok) return null;
    const searchJson = await searchRes.json();
    const raw = searchJson.CgmExpc?.cgmExpc;
    const items: any[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
    if (items.length === 0) return null;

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

// ── 임베딩 ─────────────────────────────────────────────────────────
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

// ── 1단계 (Retrieve): 법령 문서 검색 ──────────────────────────────
async function retrieveDocs(query: string): Promise<{ chunks: string[]; context: string }> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
  const embedding = await embedQuery(query);
  const { data, error } = await supabase.rpc('search_legal_docs', {
    query_embedding: embedding,
    match_count: 5,
  });
  if (error) throw new Error(`검색 오류: ${error.message}`);
  if (!data || data.length === 0) return { chunks: [], context: '' };
  const chunks = (data as any[]).map((row, i) => `[${i + 1}] (출처: ${row.source})\n${row.chunk}`);
  return { chunks, context: chunks.join('\n\n') };
}

// ── 2단계 (Grade): 문서 관련성 채점 ───────────────────────────────
async function gradeRelevance(question: string, context: string): Promise<'correct' | 'ambiguous' | 'incorrect'> {
  const prompt = `다음 질문에 대해 제공된 법령 문서가 얼마나 관련 있는지 평가하세요.

질문: ${question}

법령 문서:
${context}

평가 기준:
- correct: 문서에 질문에 직접 답할 수 있는 구체적인 조항·규정이 있음
- ambiguous: 부분적으로 관련 있으나 완전히 답하기 어려움
- incorrect: 질문과 관련 없거나 답변에 도움이 되지 않음

correct, ambiguous, incorrect 중 하나만 출력하세요.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 20, thinkingConfig: { thinkingBudget: 0 } },
      }),
    }
  );
  if (res.status === 429) await assertGeminiOk(res);   // 한도 초과는 중단, 그 밖의 실패는 ambiguous로
  if (!res.ok) return 'ambiguous';
  const json = await res.json();
  const raw = (json.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim().toLowerCase();
  if (raw.startsWith('incorrect')) return 'incorrect';
  if (raw.startsWith('correct')) return 'correct';
  return 'ambiguous';
}

// ── 3단계 (Rewrite): 쿼리 재작성 ──────────────────────────────────
async function rewriteQuery(originalQuery: string): Promise<string> {
  const prompt = `다음 질문을 가축전염병예방법 조항 검색에 최적화된 형태로 재작성하세요.
과태료, 살처분, 보상금, 소독, 신고 의무 등 법령 키워드를 포함하여 간결하게 작성하세요.

원본 질문: ${originalQuery}

재작성된 질문만 출력하세요:`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 100, thinkingConfig: { thinkingBudget: 0 } },
      }),
    }
  );
  if (res.status === 429) await assertGeminiOk(res);   // 한도 초과는 중단, 그 밖의 실패는 원래 질문으로
  if (!res.ok) return originalQuery;
  const json = await res.json();
  return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? originalQuery;
}

// ── 4단계 (Generate): 과태료 대응 답변 생성 ───────────────────────
async function generateDefenseAnswer(question: string, context: string, grade: string): Promise<string> {
  const gradeNote = grade === 'incorrect'
    ? '(참고: 검색된 법령 문서가 질문과 완전히 일치하지 않아 일반 법령 지식을 보완하여 답변합니다)\n\n'
    : '';

  const contextBlock = context
    ? `=== 관련 법령 ===\n${context}\n================\n\n`
    : '';

  const prompt = `아래 참고 내용을 바탕으로 농장주 질문에 답해주세요.
${gradeNote}${contextBlock}
[과태료 기준 — 가축전염병예방법 제60조, 반드시 이 금액 기준으로 답변]
⚠️ "가축 평가액의 X%"는 보상금 감액 기준이지 과태료가 아닙니다. 과태료는 아래 고정 금액입니다.
- 소독 의무 위반: 300만원 이하 (위반 횟수별 1차 50만·2차 100만·3차 200만원)
- 신고 의무 위반·지연: 500만원 이하 (1차 100만·2차 300만·3차 500만원)
- 이동 제한 위반: 1,000만원 이하
- 출입자 기록 미작성: 300만원 이하 (1차 50만·2차 100만·3차 200만원)
- 이의제기 기한: 과태료 통지 후 60일 이내

질문: ${question}

[출력 규칙 — 반드시 지켜주세요]
✅ 초등학생도 이해할 수 있는 쉬운 말
✅ 첫 문장에서 바로 결론 (과태료 금액 또는 이의신청 가능 여부)
✅ 해야 할 행동 ①② 두 가지만
✅ 3~4문장으로 끝낼 것
❌ 법령 조항 번호 절대 금지 (예: 제53조, 질서위반행위규제법 등 쓰지 말 것)
❌ 헤더(##, **굵게**) 절대 금지
❌ 인사말·마무리 인사 금지

[좋은 답변 예시]
"축사 소독을 안 하면 최대 200만원의 과태료가 부과될 수 있어요. ① 앞으로는 소독을 꼼꼼히 하고 ② 소독 날짜·약품·농도를 기록으로 남겨두세요."`;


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
  return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '답변을 생성할 수 없습니다.';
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

    // Step 1: Retrieve
    let { context } = await retrieveDocs(question);
    let grade: 'correct' | 'ambiguous' | 'incorrect' = 'incorrect';

    if (context) {
      // Step 2: Grade
      grade = await gradeRelevance(question, context);

      // Step 3: If ambiguous → rewrite and re-retrieve
      if (grade === 'ambiguous') {
        const rewritten = await rewriteQuery(question);
        const retry = await retrieveDocs(rewritten);
        if (retry.context) {
          context = retry.context;
          grade = await gradeRelevance(question, retry.context);
        }
      }
    }

    // 법령해석 API — 병렬로 조회
    const lawInterp = await fetchLawInterpretation(question);
    const finalContext = lawInterp
      ? `${context}\n\n=== 농식품부 법령해석 ===\n${lawInterp}`
      : context;

    // Step 4: Generate
    const answer = await generateDefenseAnswer(question, finalContext, grade);

    return new Response(JSON.stringify({ answer, grade }), {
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
