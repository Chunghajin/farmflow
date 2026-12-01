import { adminClient, requireUser } from '../_shared/auth.ts';
import { isRateLimitError, rateLimitResponse, SEARCH_UNAVAILABLE_MESSAGE } from '../_shared/gemini.ts';
import { embedQuery, newEmbedStats, type EmbedStats } from '../_shared/embed.ts';
import { llmGenerate, llmGenerateDetailed, type LlmResult } from '../_shared/llm.ts';
import { FINE_BASIS_RULE, finalizeAnswerBasis, generalModeRules, groundingRules, normalizeLawText, normalizePercentWords, type AnswerBasis } from '../_shared/grounding.ts';
import { mergeDocRows, type DocRow } from '../_shared/doc-merge.ts';


// 요청 전체 시간 예산 (Codex 검수 #7, 2026-11-29 — consultant-rag와 같은 60초)
//   생성 모델은 요청 시작 후 60초 안에서만 부른다(_shared/llm.ts deadline: 남은 시간이 5초 미만이면 다음 공급자를 안 부름).
//   임베딩 호출은 10초 제한. 법령해석 API는 원래 5초 제한.
const REQUEST_BUDGET_MS = 60_000;
// defense-rag는 관련성 판정·질문 재작성(보조 단계)까지 LLM을 최대 4번 부른다.
// 보조 단계는 시작 후 30초까지만 하고, 넘으면 그때까지 찾은 자료로 바로 답한다(최종 답변 시간 확보)
const AUX_BUDGET_MS = 30_000;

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

// ── 임베딩: _shared/embed.ts(질문 임베딩 캐시, migration 016) ──────────

// ── 1단계 (Retrieve): 법령 문서 검색 ──────────────────────────────
async function retrieveDocs(query: string, stats?: EmbedStats): Promise<DocRow[]> {
  const supabase = adminClient();
  const embedding = await embedQuery(query, stats);
  const { data, error } = await supabase.rpc('search_legal_docs', {
    query_embedding: embedding,
    match_count: 5,
  });
  if (error) throw new Error(`검색 오류: ${error.message}`);
  return ((data ?? []) as any[]).map((row) => ({
    id: row.id ?? null,
    source: String(row.source ?? ''),
    chunk: String(row.chunk ?? ''),
    similarity: Number(row.similarity ?? 0),
  }));
}

// 프롬프트에 넣는 형식. 법령 비율 표기만 바꾸고(normalizeLawText) 원문 행은 그대로 둔다
function formatDocs(rows: DocRow[]): string {
  return rows.map((row, i) => `[${i + 1}] (출처: ${row.source})\n${normalizeLawText(row.chunk)}`).join('\n\n');
}

// 검색 실패(임베딩 시간 초과·오류)는 자료 없음으로. 한도 초과(429)는 그대로 던진다(핸들러가 "근거 검색이 어려워요"로 답함)
async function retrieveDocsSafe(query: string, stats?: EmbedStats): Promise<DocRow[]> {
  try {
    return await retrieveDocs(query, stats);
  } catch (e) {
    if (isRateLimitError(e)) throw e;
    console.error(`[defense-rag] 검색 실패, 자료 없이 진행: ${(e as Error)?.message ?? e}`);
    return [];
  }
}

// ── 2단계 (Grade): 문서 관련성 채점 ───────────────────────────────
async function gradeRelevance(question: string, context: string, deadline: number): Promise<'correct' | 'ambiguous' | 'incorrect'> {
  const prompt = `다음 질문에 대해 제공된 법령 문서가 얼마나 관련 있는지 평가하세요.

질문: ${question}

법령 문서:
${context}

평가 기준:
- correct: 문서에 질문에 직접 답할 수 있는 구체적인 조항·규정이 있음
- ambiguous: 부분적으로 관련 있으나 완전히 답하기 어려움
- incorrect: 질문과 관련 없거나 답변에 도움이 되지 않음

correct, ambiguous, incorrect 중 하나만 출력하세요.`;

  let raw: string;
  try {
    raw = (await llmGenerate('text', 'defense-rag:grade', { parts: [{ text: prompt }], maxOutputTokens: 20, temperature: 0, deadline })).toLowerCase();
  } catch (e) {
    if (isRateLimitError(e)) throw e;   // 한도 초과는 중단, 그 밖의 실패는 ambiguous로
    return 'ambiguous';
  }
  if (raw.startsWith('incorrect')) return 'incorrect';
  if (raw.startsWith('correct')) return 'correct';
  return 'ambiguous';
}

// ── 3단계 (Rewrite): 쿼리 재작성 ──────────────────────────────────
async function rewriteQuery(originalQuery: string, deadline: number): Promise<string> {
  const prompt = `다음 질문을 가축전염병예방법 조항 검색에 최적화된 형태로 재작성하세요.
과태료, 살처분, 보상금, 소독, 신고 의무 등 법령 키워드를 포함하여 간결하게 작성하세요.

원본 질문: ${originalQuery}

재작성된 질문만 출력하세요:`;

  try {
    const text = await llmGenerate('text', 'defense-rag:rewrite', { parts: [{ text: prompt }], maxOutputTokens: 100, temperature: 0.1, deadline });
    return text || originalQuery;
  } catch (e) {
    if (isRateLimitError(e)) throw e;   // 한도 초과는 중단, 그 밖의 실패는 원래 질문으로
    return originalQuery;
  }
}

// ── 4단계 (Generate): 과태료 대응 답변 생성 ───────────────────────
// 2026-12-01: 과태료는 질문한 위반 행위 한 가지만. v11 운영 확인에서 "소독 안 하면 과태료 얼마야?"에 묻지 않은 소독설비 미설치(터목)를
//   덧붙이면서 식용란 수집판매업자 행(100·400·800만원)을 썼다(10번 중 1번, 농장주 행은 100·400·1,000만원)
// 2026-12-01: 근거가 없으면 "확인하기 어렵다"로 끝내지 않고 일반 안내 모드(_shared/grounding.ts). 자료가 0건이면 코드가 정하고,
// 있으면 모델이 관련성을 판단해 답 맨 앞에 접두 문장을 쓴다. grade가 incorrect여도 강제하지 않는다(판정이 흔들려 맞는 근거를 버릴 수 있음)
async function generateDefenseAnswer(question: string, context: string, grade: string, deadline: number): Promise<LlmResult & { basis: AnswerBasis; generalRemoved: number }> {
  const forcedGeneral = !context.trim();
  const gradeNote = grade === 'incorrect' && !forcedGeneral
    ? '(참고: 검색된 법령 문서가 질문과 맞지 않을 수 있습니다. 질문에 맞는 근거가 없으면 일반 안내 규칙으로 답하세요)\n\n'
    : '';

  const contextBlock = context
    ? `=== 관련 법령 ===\n${context}\n================\n\n`
    : '(제공된 법령·지침 자료 없음)\n\n';

  const prompt = `아래 참고 내용을 바탕으로 농장주 질문에 답해주세요.
${gradeNote}${contextBlock}
질문: ${question}

[근거 규칙 — 절대 준수]
${groundingRules('관련 법령 자료', { generalMode: true })}
${generalModeRules(forcedGeneral)}

[출력 규칙 — 반드시 지켜주세요]
✅ 초등학생도 이해할 수 있는 쉬운 말
✅ 첫 문장에서 바로 결론 (자료에 있으면 과태료 금액·이의신청 가능 여부, 없으면 일반 안내 문장)
✅ 근거가 있을 때만 해야 할 행동 ①② 두 가지
✅ 3~4문장으로 끝낼 것
✅ 과태료 금액을 물을 때만: 질문한 사람은 가축을 기르는 농장주다(과태료 표의 "가축사육시설을 갖추고 있는 소유자등"). 자료에 대상자별 금액이 나뉘어 있으면 한 대상자 행의 금액만 1회·2회·3회 이상 위반 순서대로 쓰고, 금액 앞에 어느 대상자 기준인지 밝힐 것(예: "가축을 기르는 농장 기준"). 질문이 차량·운반처럼 다른 대상자의 의무를 묻는 것이면 그 대상자 행을 쓴다. 여러 대상자 금액을 섞지 말 것
✅ 과태료 금액은 질문한 위반 행위(예: 소독을 하지 않은 경우) 한 가지만 쓸 것. 묻지 않은 다른 위반 행위(예: 소독설비를 갖추지 않은 경우)의 금액은 덧붙이지 말 것
✅ 이의신청·절차를 물을 때는 자료의 기한·방법을 그대로 첫 문장에 쓸 것
${FINE_BASIS_RULE.replace(/^- /, '✅ ')}
❌ 법령 조항 번호 절대 금지 (예: 제53조, 질서위반행위규제법 등 쓰지 말 것)
❌ 헤더(##, **굵게**) 절대 금지
❌ 인사말·마무리 인사 금지

[좋은 답변 예시 — 자료에 가축사육시설 소유자등의 소독 미실시 과태료가 "1회 ○만원, 2회 △만원, 3회 이상 □만원"으로 있을 때. 기호 자리에는 자료의 숫자만 쓸 것]
"축사 소독을 안 하면 1회 위반 ○만원, 2회 위반 △만원, 3회 이상 위반 □만원의 과태료가 부과될 수 있어요. ① 앞으로는 소독을 꼼꼼히 하고 ② 소독 날짜·약품·농도를 기록으로 남겨두세요."`;


  const r = await llmGenerateDetailed('text', 'defense-rag:answer', { parts: [{ text: prompt }], maxOutputTokens: 600, temperature: 0.1, deadline });
  if (!r.text) return { ...r, text: '답변을 생성할 수 없습니다.', basis: 'grounded', generalRemoved: 0 };
  const fin = finalizeAnswerBasis(r.text, { forcedGeneral, question });
  if (fin.removed.length) console.log(JSON.stringify({ defense_general_removed: fin.removed }));
  return { ...r, text: fin.basis === 'grounded' ? normalizePercentWords(fin.text) : fin.text, basis: fin.basis, generalRemoved: fin.removed.length };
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

  const startedAt = Date.now();
  const deadline = startedAt + REQUEST_BUDGET_MS;
  const auxDeadline = startedAt + AUX_BUDGET_MS;
  const auxLeft = () => Date.now() < auxDeadline;
  const embedStats = newEmbedStats();   // 이 요청에서 쓴 임베딩 수(API·캐시). 응답 embedUsage
  try {
    const { question } = await req.json();
    if (!question) throw new Error('질문이 없습니다.');

    // 법령해석 API는 검색과 함께 시작해 둔다(5초 제한)
    const lawInterpTask = fetchLawInterpretation(question);

    // Step 1: Retrieve (임베딩·검색이 실패하면 자료 없이 답한다. 한도 초과는 중단)
    // 임베딩 한도 초과(429)면 근거 없이 과태료를 답하지 않고 잠시 후 다시 물어보게 한다(2026-12-01 한도 소진 때
    // "지금 요청이 많아요" 오류만 보였다). 정상 응답(200)이라 화면은 이 문장을 AI 답처럼 보여 준다
    let rows: DocRow[];
    try {
      rows = await retrieveDocsSafe(question, embedStats);
    } catch (e) {
      if (!isRateLimitError(e)) throw e;
      console.error('[defense-rag] 임베딩 한도 초과, 근거 검색 불가 안내로 답함');
      return new Response(JSON.stringify({
        answer: SEARCH_UNAVAILABLE_MESSAGE, searchUnavailable: true, sources: [], embedUsage: embedStats,
      }), { headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
    }
    let context = formatDocs(rows);
    let grade: 'correct' | 'ambiguous' | 'incorrect' = 'incorrect';
    let retried = false;

    if (context && auxLeft()) {
      // Step 2: Grade
      grade = await gradeRelevance(question, context, auxDeadline);

      // Step 3: If ambiguous → rewrite and re-retrieve (보조 예산 안에서만)
      // 재검색 결과로 처음 결과를 바꾸지 않고 합친다(중복 제거, 유사도 순 — _shared/doc-merge.ts).
      // 바꾸면 처음 찾은 근거(예: 별표 3 과태료 행)가 빠져 "확인하기 어렵다"로 답했다(2026-11-29 운영 11번 중 1번)
      if (grade === 'ambiguous' && auxLeft()) {
        const rewritten = await rewriteQuery(question, auxDeadline);
        // 재검색에서 한도를 넘으면 처음 찾은 자료로 답한다
        const retry = auxLeft() ? await retrieveDocsSafe(rewritten, embedStats).catch((e) => { if (isRateLimitError(e)) return [] as DocRow[]; throw e; }) : [];
        if (retry.length) {
          rows = mergeDocRows(rows, retry);
          context = formatDocs(rows);
          retried = true;
          if (auxLeft()) grade = await gradeRelevance(question, context, auxDeadline);
        }
      }
    }
    if (!auxLeft()) console.error(`[defense-rag] 보조 단계가 ${AUX_BUDGET_MS}ms를 넘어 지금까지 찾은 자료로 답함(grade=${grade})`);

    const lawInterp = await lawInterpTask;
    const finalContext = lawInterp
      ? `${context}\n\n=== 농식품부 법령해석 ===\n${lawInterp}`
      : context;

    // Step 4: Generate
    const r = await generateDefenseAnswer(question, finalContext, grade, deadline);

    // provider·model: 실제로 답한 공급자·모델(최종 답변 기준), modelFallback: 대체 모델로 답했는지
    return new Response(JSON.stringify({
      answer: r.text, provider: r.provider, model: r.model, modelFallback: r.fallback, grade, retried, docCount: rows.length,
      basis: r.basis, generalRemoved: r.generalRemoved,   // 2026-12-01: 'general'이면 화면은 "일반 안내"로 표시
      // 답에 참고한 법령 조각(consultant-rag와 같은 형식). 화면은 "참고한 지침"으로 보여 준다(QA G, 2026-11-30). 일반 안내는 비움
      sources: r.basis === 'general' ? [] : rows.map(d => ({ source: d.source, chunk: d.chunk })),
      embedUsage: embedStats,   // 임베딩 API 호출 수와 캐시 적중 수(회귀 평가가 회차마다 센다)
    }), {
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
