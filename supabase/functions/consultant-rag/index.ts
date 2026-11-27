import { requireUser, adminClient } from '../_shared/auth.ts';
import { assertGeminiOk, isRateLimitError, rateLimitResponse } from '../_shared/gemini.ts';
import {
  CHECK_TASKS, CATEGORY_LABELS, computeAutoCheckedIds, hasVehicleNoneToday, isTaskVisible,
  periodStarts, resolveFarmKinds, KST_OFFSET_MIN, type Freq,
} from '../_shared/checklist.ts';

const GEMINI_KEY = Deno.env.get('GEMINI_KEY')!;
const MODEL = 'gemini-2.5-flash';

// 날짜·기간은 한국 시간 기준 (Edge Function 런타임은 UTC → _shared의 KST_OFFSET_MIN 사용)
const DAY_MS = 24 * 60 * 60 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info, x-eval-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Source = { source: string; chunk: string };
type RecordRow = { type: string; title: string; created_at: string; form_data: unknown };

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
  await assertGeminiOk(res, '임베딩');
  const json = await res.json();
  return json.embedding.values;
}

// ── 사용자 기록 로드 ────────────────────────────────────────────
// userId는 반드시 requireUser로 검증된 값만 넘길 것 (service role이라 RLS 미적용)
// 최근 7일 요약과 체크리스트(오늘/이번 주/이번 달) 판정에 필요한 기간만 한 번에 가져온다.
async function loadUserRecords(userId: string, now: Date): Promise<RecordRow[]> {
  const p = periodStarts(now, KST_OFFSET_MIN);
  const since = Math.min(p.month, p.week, p.day - 6 * DAY_MS);
  const { data, error } = await adminClient()
    .from('records')
    .select('type, title, created_at, form_data')
    .eq('user_id', userId)
    .gte('created_at', new Date(since).toISOString())
    .order('created_at', { ascending: false })
    .limit(500);
  if (error || !data) return [];
  return data as RecordRow[];
}

function kstDateLabel(ms: number): string {
  return new Date(ms).toLocaleDateString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short',
  });
}

// ── Tool 1: SQL DB — 최근 7일 방역 기록 (날짜별, 기록 없는 날도 표시) ─────
function toolRecentRecords(rows: RecordRow[], now: Date): string {
  const p = periodStarts(now, KST_OFFSET_MIN);
  const lines: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const start = p.day - i * DAY_MS;
    const end = start + DAY_MS;
    const dayRows = rows
      .filter(r => { const t = new Date(r.created_at).getTime(); return t >= start && t < end; })
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const items = dayRows.map(r => `${r.type}(${r.title})`).join(', ');
    lines.push(`${kstDateLabel(start)}${i === 0 ? ' 오늘' : ''}: ${items || '기록 없음'}`);
  }
  return lines.join('\n');
}

// ── Tool 1-2: 농장 정보 — 축종·두수 (축사명·주소는 넣지 않음) ─────────
async function toolFarmProfile(userId: string): Promise<{ text: string; kinds: Set<string> | null }> {
  const db = adminClient();
  const [{ data: barns }, { data: profile }] = await Promise.all([
    db.from('barns').select('kind, head_count').eq('user_id', userId),
    db.from('profiles').select('farm_types, livestock_count').eq('id', userId).maybeSingle(),
  ]);
  const barnRows = (barns ?? []) as { kind: string | null; head_count: number | null }[];
  const kinds = resolveFarmKinds(barnRows.map(b => b.kind), (profile as any)?.farm_types);

  if (barnRows.length > 0) {
    const byKind = new Map<string, number>();
    barnRows.forEach(b => {
      const k = b.kind || '기타';
      byKind.set(k, (byKind.get(k) ?? 0) + (b.head_count ?? 0));
    });
    const parts = [...byKind].map(([k, n]) => (n > 0 ? `${k} ${n}두` : `${k} (두수 미입력)`));
    return { text: `축사 ${barnRows.length}개, 축종·두수: ${parts.join(', ')}`, kinds };
  }
  if (kinds) {
    const total = (profile as any)?.livestock_count;
    return { text: `축종: ${[...kinds].join(', ')}${total ? `, 전체 사육 두수 약 ${total}두` : ''} (축사 미등록, 농장 설정 기준)`, kinds };
  }
  return { text: '등록된 축사·축종 정보 없음', kinds: null };
}

// ── Tool 1-3: 체크리스트 현황 — 앱 체크리스트 화면과 같은 기준 ────────────
// 완료 판정: form_data.checklist_item이 있으면 그 항목만, 없으면 기록 type 매핑(_shared/checklist.ts)
// 축종 필터: 사용자 축종에 해당하는 항목만. 근로자 항목은 고용 여부를 앱 기기에만 저장하므로 제외(앱 기본값과 같음)
function toolChecklist(rows: RecordRow[], kinds: Set<string> | null, now: Date): string {
  const done = computeAutoCheckedIds(rows, now, KST_OFFSET_MIN);
  const vehicleNone = hasVehicleNoneToday(rows, now, KST_OFFSET_MIN);
  const visible = CHECK_TASKS.filter(t => isTaskVisible(t, { hasWorkers: false, vehicleNone, farmKinds: kinds }));

  const label: Record<Freq, string> = { daily: '일간(오늘)', weekly: '주간(이번 주 월요일부터)', monthly: '월간(이번 달)' };
  const fmt = (t: typeof CHECK_TASKS[number]) => {
    const tags = [CATEGORY_LABELS[t.category]];
    if (t.mandatory) tags.push('필수');
    const pen = t.penalty?.match(/(\d+)%/)?.[1];
    if (pen) tags.push(`미이행 시 보상금 감액 위험 ${pen}%`);
    return `${t.title}(${tags.join(', ')})`;
  };

  const blocks = (['daily', 'weekly', 'monthly'] as Freq[]).map(f => {
    const items = visible.filter(t => t.freq === f);
    const ok = items.filter(t => done.has(t.id));
    const todo = items.filter(t => !done.has(t.id));
    return `[${label[f]}] 완료 ${ok.length}/${items.length}
미완료: ${todo.length ? todo.map(fmt).join('; ') : '없음'}
완료: ${ok.length ? ok.map(t => t.title).join('; ') : '없음'}`;
  });
  const notes = [
    vehicleNone ? '오늘은 "차량 출입 없음"으로 기록되어 차량 항목을 제외함.' : '',
  ].filter(Boolean).join(' ');
  return `${blocks.join('\n\n')}${notes ? `\n${notes}` : ''}`;
}

// ── Tool 2: Vector DB — 방역 지침·법령 검색 ───────────────────────
async function toolVectorSearch(query: string): Promise<{ text: string; sources: Source[] }> {
  const embedding = await embedQuery(query);
  const { data, error } = await adminClient().rpc('search_legal_docs', {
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
  const useRecords = /내|우리|농장|기록|현황|했는지|했나|완료|오늘|이번 ?주|빠진|빠졌|누락|못 ?한|안 ?한|항목/.test(q);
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
  await assertGeminiOk(res);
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
  temperature: number = DEFAULT_TEMPERATURE,
  todayLabel: string = '',
): Promise<string> {
  const sections: string[] = [];
  if (toolResults.farm) sections.push(`=== 우리 농장 정보 ===\n${toolResults.farm}`);
  if (toolResults.checklist) sections.push(`=== 방역 체크리스트 현황 (${todayLabel} 기준, 우리 농장 축종에 해당하는 항목만) ===\n${toolResults.checklist}`);
  if (toolResults.records) sections.push(`=== 최근 7일 방역 기록 (날짜별, "기록 없음"은 그날 저장된 기록이 하나도 없다는 뜻) ===\n${toolResults.records}`);
  if (toolResults.vector) sections.push(`=== 관련 법령·지침 ===\n${toolResults.vector}`);
  if (toolResults.kahis) sections.push(`=== 지역 발생 현황 (KAHIS) ===\n${toolResults.kahis}`);

  const context = sections.join('\n\n');
  const hasFarmData = !!(toolResults.records || toolResults.checklist);

  const prompt = `당신은 농장주를 돕는 가축방역 전문 도우미입니다. 오늘은 ${todayLabel}입니다.
${context ? `\n${context}\n` : '\n(제공된 방역 기록·지침 자료 없음)\n'}
질문: ${question}

[답변 규칙 — 절대 준수]
- 위에 제공된 농장 정보·체크리스트·방역 기록과 법령·지침 자료에 근거해서만 답변. 자료에 근거가 없는 내용은 추측하거나 지어내지 말고 "제공된 자료로는 확인하기 어렵습니다"라고 분명히 말한 뒤, 확인할 수 있는 곳(가축방역기관, 관할 시군 방역부서)을 안내
- 가축의 증상·폐사·질병 의심에 관한 질문에는 병명을 진단하거나 단정하지 말 것. 즉시 가축방역기관(1588-4060, 1588-9060)에 신고하고 수의사와 상담하라고 첫 부분에서 안내
- 아직 못 한 일·우선순위를 물으면 체크리스트의 "미완료" 항목만 근거로, 보상금 감액 위험이 있는 필수 항목부터 순서대로 제시
- 특정 기록이 빠진 날을 물으면 최근 7일 방역 기록에서 해당 기록이 없는 날짜만 정확히 말하고, 7일 범위 밖의 날짜는 확인할 수 없다고 답할 것
- 쉬운 말로 작성하되, 자료에 있는 구체적인 수치·주기·방법은 포함
- 근거가 있을 때 ${hasFarmData ? '우리 농장 축종·기록을 바탕으로 ' : ''}해야 할 것 ①②③ 번호로 2~3가지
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
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

  // 로그인 사용자 JWT가 있을 때만 동작 (anon 키·비로그인은 401). body의 userId는 받지 않는다.
  const auth = await requireUser(req, CORS);
  if (!auth.ok) return auth.response;
  const userId = auth.userId;

  const respond = (payload: unknown) => new Response(JSON.stringify(payload), {
    headers: { 'content-type': 'application/json', ...CORS },
  });

  try {
    const body = await req.json();
    const question = body?.question;
    if (!question) throw new Error('질문이 없습니다.');
    const evalOpts = parseEvalOptions(req, body?.eval);
    const temperature = evalOpts?.temperature ?? DEFAULT_TEMPERATURE;

    // 평가 기준선: 도구·자료·규칙 없이 바로 답변
    if (evalOpts && !evalOpts.useContext) {
      const answer = await generateBaselineAnswer(question, temperature);
      return respond({ answer, sources: [], toolsUsed: [], eval: evalOpts });
    }

    // Step 1: Plan
    const planResult = plan(question);
    const now = new Date();

    // Step 2: Execute tools in parallel
    // 농장 정보(축종·두수)와 체크리스트 현황은 항상 포함한다.
    const toolResults: Record<string, string> = {};
    let sources: Source[] = [];

    const farmTask = (async () => {
      const [rows, farm] = await Promise.all([loadUserRecords(userId, now), toolFarmProfile(userId)]);
      toolResults.farm = farm.text;
      toolResults.checklist = toolChecklist(rows, farm.kinds, now);
      if (planResult.useRecords) toolResults.records = toolRecentRecords(rows, now);
    })();

    const promises: Promise<void>[] = [farmTask];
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
    const answer = await generateConsultantAnswer(question, toolResults, temperature, kstDateLabel(now.getTime()));

    return respond({
      answer,
      sources,            // 답변 생성에 참고한 지침 조각 [{ source, chunk }]
      toolsUsed: Object.keys(toolResults),
      ...(evalOpts ? { eval: evalOpts } : {}),   // 평가 모드일 때만: 실제 적용된 조건
    });
  } catch (e: any) {
    // Gemini 429는 다른 오류와 구분해 429로 돌려준다
    if (isRateLimitError(e)) return rateLimitResponse(e, CORS);
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { 'content-type': 'application/json', ...CORS },
    });
  }
});
