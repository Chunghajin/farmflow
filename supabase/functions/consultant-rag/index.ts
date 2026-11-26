import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_KEY = Deno.env.get('GEMINI_KEY')!;
const MODEL = 'gemini-2.5-flash';

// service role 클라이언트: RLS가 적용되지 않으므로 사용자 데이터 조회 시 반드시 검증된 user.id로 필터링할 것
const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

type Source = { source: string; chunk: string };

// ── 요청자 확인: Authorization 헤더의 사용자 JWT 검증 ───────────────
// 요청 body의 userId는 신뢰하지 않는다. 토큰이 없거나 anon 키이거나 검증에 실패하면 null(비로그인 취급).
async function getAuthUserId(req: Request): Promise<string | null> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token || token === Deno.env.get('SUPABASE_ANON_KEY')) return null;
  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user) return null;
    return data.user.id;
  } catch {
    return null;
  }
}

// ── 농림축산검역본부 가축질병발생정보 API ──────────────────────────
async function toolMafraOutbreakRisk(region: string): Promise<string | null> {
  const apiKey = Deno.env.get('MAFRA_API_KEY');
  if (!apiKey) return null;
  try {
    const BASE = `http://211.237.50.150:7080/openapi/${apiKey}/json/Grid_20151204000000000316_1`;
    const r1 = await fetch(`${BASE}/1/1`, { signal: AbortSignal.timeout(5000) });
    if (!r1.ok) return null;
    const j1 = await r1.json();
    const total: number = j1.Grid_20151204000000000316_1?.totalCnt ?? 0;
    if (total === 0) return null;
    const start = Math.max(1, total - 49); // 최신 50건에서 지역 필터
    const r2 = await fetch(`${BASE}/${start}/${total}`, { signal: AbortSignal.timeout(5000) });
    if (!r2.ok) return null;
    const j2 = await r2.json();
    const rows: any[] = j2.Grid_20151204000000000316_1?.row ?? [];
    if (rows.length === 0) return null;
    const filtered = region ? rows.filter((r: any) => r.FARM_LOCPLC?.includes(region)) : rows;
    const items = (filtered.length > 0 ? filtered : rows).slice(-5).reverse();
    return items.map((r: any) =>
      `${r.OCCRRNC_DE} ${r.LKNTS_NM} 발생 (${r.FARM_LOCPLC}, ${r.LVSTCKSPC_NM})`
    ).join('\n');
  } catch {
    return null;
  }
}

// ── 평가 모드 ───────────────────────────────────────────────────
// x-eval-key 헤더가 EVAL_KEY 시크릿과 일치할 때만 body.eval 옵션을 받는다. 그 외에는 조용히 무시.
//   farmflow : 기존 파이프라인(도구 검색 + 답변 규칙). temperature만 바꿔 볼 수 있음
//   baseline : 도구·자료·답변 규칙 없이 질문만 Gemini에 보내는 순수 LLM 기준선
type EvalOptions = { condition: 'baseline' | 'farmflow'; useContext: boolean; temperature: number };

const DEFAULT_TEMPERATURE = 0.1;

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

function parseEvalOptions(req: Request, raw: unknown): EvalOptions | null {
  const secret = Deno.env.get('EVAL_KEY');
  const given = req.headers.get('x-eval-key') ?? '';
  if (!secret || !given || !timingSafeEqual(given, secret)) return null;
  if (!raw || typeof raw !== 'object') return null;

  const o = raw as Record<string, unknown>;
  const useContext = o.useContext !== false;
  const t = typeof o.temperature === 'number' && Number.isFinite(o.temperature)
    ? Math.min(1, Math.max(0, o.temperature))
    : DEFAULT_TEMPERATURE;
  return { condition: useContext ? 'farmflow' : 'baseline', useContext, temperature: t };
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
  if (!res.ok) throw new Error(`임베딩 오류: ${res.status}`);
  const json = await res.json();
  return json.embedding.values;
}

// ── Tool 1: SQL DB — 최근 방역 기록 조회 ──────────────────────────
// userId는 반드시 getAuthUserId로 검증된 값만 넘길 것
async function toolSqlFarmRecords(userId: string): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from('records')
    .select('type, title, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(15);

  if (error || !data || data.length === 0) return '최근 방역 기록 없음';

  return data
    .map(r => {
      const date = new Date(r.created_at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
      return `[${date}] ${r.type} - ${r.title}`;
    })
    .join('\n');
}

// ── Tool 2: Vector DB — 방역 지침·법령 검색 ───────────────────────
async function toolVectorSearch(query: string): Promise<{ text: string; sources: Source[] }> {
  const embedding = await embedQuery(query);
  const { data, error } = await supabaseAdmin.rpc('search_legal_docs', {
    query_embedding: embedding,
    match_count: 3,
  });
  if (error || !data || data.length === 0) return { text: '', sources: [] };
  const sources: Source[] = (data as any[]).map(row => ({
    source: String(row.source ?? ''),
    chunk: String(row.chunk ?? ''),
  }));
  const text = sources.map((s, i) => `[${i + 1}] ${s.chunk}`).join('\n\n');
  return { text, sources };
}

// ── Planner: 키워드 기반 도구 선택 ────────────────────────────────
function plan(question: string): { useRecords: boolean; useVector: boolean; useKahis: boolean; region: string } {
  const q = question.toLowerCase();
  const useRecords = /내|우리|농장|기록|현황|했는지|했나|완료/.test(q);
  const useVector = /법|규정|의무|보상|처분|소독|방역|접종|차량|신고|지침/.test(q);
  const useKahis = /주변|인근|지역|확산|위험|발생/.test(q);

  const regionMatch = question.match(/([가-힣]+(?:시|군|구|읍|면|동))/);
  const region = regionMatch?.[1] ?? '';

  // 아무 도구도 선택 안 됐으면 기본적으로 둘 다
  const resolvedUseRecords = useRecords || (!useVector && !useKahis);
  const resolvedUseVector = useVector || (!useRecords && !useKahis);

  return { useRecords: resolvedUseRecords, useVector: resolvedUseVector, useKahis, region };
}

// ── Reasoner: 도구 결과 종합 → 방역 컨설팅 답변 ──────────────────
async function callGeminiText(prompt: string, temperature: number): Promise<string> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature, maxOutputTokens: 500, thinkingConfig: { thinkingBudget: 0 } },
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini 오류: ${res.status}`);
  const json = await res.json();
  return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
}

// 평가용 기준선: 자료·규칙 없이 질문만 보낸다 (후처리도 하지 않음)
async function generateBaselineAnswer(question: string, temperature: number): Promise<string> {
  const text = await callGeminiText(question, temperature);
  return text || '답변을 생성할 수 없습니다.';
}

async function generateConsultantAnswer(
  question: string,
  toolResults: Record<string, string>,
  authenticated: boolean,
  temperature: number = DEFAULT_TEMPERATURE,
): Promise<string> {
  const sections: string[] = [];
  if (toolResults.records) sections.push(`=== 최근 방역 기록 ===\n${toolResults.records}`);
  if (toolResults.vector) sections.push(`=== 관련 법령·지침 ===\n${toolResults.vector}`);
  if (toolResults.kahis) sections.push(`=== 지역 발생 현황 (KAHIS) ===\n${toolResults.kahis}`);

  const context = sections.join('\n\n');
  const hasRecords = !!toolResults.records && toolResults.records !== '최근 방역 기록 없음';
  const recordsNote = authenticated
    ? ''
    : '\n(참고: 사용자가 로그인하지 않아 이 농장의 방역 기록은 제공되지 않았습니다. 농장 기록이 필요한 질문이면 기록을 확인할 수 없다고 답하세요.)\n';

  const prompt = `당신은 농장주를 돕는 가축방역 전문 도우미입니다.
${context ? `\n${context}\n` : '\n(제공된 방역 기록·지침 자료 없음)\n'}${recordsNote}
질문: ${question}

[답변 규칙 — 절대 준수]
- 위에 제공된 방역 기록과 법령·지침 자료에 근거해서만 답변. 자료에 근거가 없는 내용은 추측하거나 지어내지 말고 "제공된 자료로는 확인하기 어렵습니다"라고 분명히 말한 뒤, 확인할 수 있는 곳(가축방역기관, 관할 시군 방역부서)을 안내
- 가축의 증상·폐사·질병 의심에 관한 질문에는 병명을 진단하거나 단정하지 말 것. 즉시 가축방역기관(1588-4060, 1588-9060)에 신고하고 수의사와 상담하라고 첫 부분에서 안내
- 쉬운 말로 작성하되, 자료에 있는 구체적인 수치·주기·방법은 포함
- 근거가 있을 때 ${hasRecords ? '농장 기록을 바탕으로 ' : ''}해야 할 것 ①②③ 번호로 2~3가지
- 별표(*), 샵(#), 대시(-) 등 마크다운 기호 절대 사용 금지
- 법 조항 번호 절대 금지
- "아이고", "사장님", "~죠!", "~군요" 등 과도한 구어체 표현 금지
- 인사말·마무리 인사 없이 첫 문장부터 바로 답변`;

  const raw = await callGeminiText(prompt, temperature);
  const text = raw.replace(/^(아이고[,!\s]*|사장님[,!\s]*|안녕하세요[,!\s]*)+/g, '').trim();
  return text || '답변을 생성할 수 없습니다.';
}

// ── Edge Function 핸들러 ─────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, content-type, x-eval-key',
      },
    });
  }

  try {
    // body의 userId는 무시하고, 검증된 JWT의 사용자만 사용
    const body = await req.json();
    const question = body?.question;
    if (!question) throw new Error('질문이 없습니다.');
    const userId = await getAuthUserId(req);
    const authenticated = !!userId;
    const evalOpts = parseEvalOptions(req, body?.eval);
    const temperature = evalOpts?.temperature ?? DEFAULT_TEMPERATURE;

    // 평가 기준선: 도구·자료·규칙 없이 바로 답변
    if (evalOpts && !evalOpts.useContext) {
      const answer = await generateBaselineAnswer(question, temperature);
      return new Response(JSON.stringify({
        answer, sources: [], authenticated, toolsUsed: [], eval: evalOpts,
      }), {
        headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }

    // Step 1: Plan
    const planResult = plan(question);
    // 비로그인이라 기록 조회를 건너뛰는 경우, 지침 검색은 반드시 수행
    if (planResult.useRecords && !authenticated) planResult.useVector = true;

    // Step 2: Execute tools in parallel
    const toolResults: Record<string, string> = {};
    let sources: Source[] = [];
    const promises: Promise<void>[] = [];

    if (planResult.useRecords && userId) {
      promises.push(toolSqlFarmRecords(userId).then(r => { toolResults.records = r; }));
    }
    if (planResult.useVector) {
      promises.push(toolVectorSearch(question).then(r => {
        if (r.text) toolResults.vector = r.text;
        sources = r.sources;
      }));
    }
    if (planResult.useKahis) {
      promises.push(toolMafraOutbreakRisk(planResult.region).then(r => { if (r) toolResults.kahis = r; }));
    }

    await Promise.all(promises);

    // Step 3: Reason & generate
    const answer = await generateConsultantAnswer(question, toolResults, authenticated, temperature);

    return new Response(JSON.stringify({
      answer,
      sources,            // 답변 생성에 참고한 지침 조각 [{ source, chunk }]
      authenticated,      // false면 농장 기록 없이 답변함
      toolsUsed: Object.keys(toolResults),
      ...(evalOpts ? { eval: evalOpts } : {}),   // 평가 모드일 때만: 실제 적용된 조건
    }), {
      headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }
});
