import { requireUser, adminClient } from '../_shared/auth.ts';
import { isRateLimitError, rateLimitResponse } from '../_shared/gemini.ts';
import { embedQuery, newEmbedStats, type EmbedStats } from '../_shared/embed.ts';
import { ambiguousFineQuery, asksAboutCompensation, asksAboutFarm, buildConsultantPrompt, buildKnowledgePrompt, buildTopicPrompt, clampHistory, parseTopicVerdict, knowledgeRule, strictReason, topicText, type HistoryTurn, type PromptOptions, type TopicVerdict, mentionsSymptom, stripOtherIncompleteForGaps, buildRelevancePrompt, farmOnlyGeneral, generalContext, isAmbiguousAmount, isForcedGeneral, needsRelevanceCheck, parseRelevance, COMPENSATION_KEYWORDS, COMPENSATION_QUERIES, COMPENSATION_SOURCE_LIKE, buildRecordGaps, clampQuestion, estimateTokens, formatDayItems, limitOtherIncomplete, CONSULTANT_PROMPT_VERSION, UPCOMING_COMPENSATION_SOURCE, UPCOMING_COMPENSATION_TEXT, type RecordTypeInfo } from './prompt.ts';
import { llmGenerate, llmGenerateDetailed, type LlmResult } from '../_shared/llm.ts';
import { dropDiseaseSentences, finalizeAnswerBasis, finalizeKnowledgeAnswer, normalizeLawText, normalizePercentWords, type AnswerBasis } from '../_shared/grounding.ts';
import { mergeDocRows, pickDocRows, type DocRow } from '../_shared/doc-merge.ts';
import {
  AUTO_CHECK_MAP, CHECK_TASKS, CATEGORY_LABELS, byPenaltyPriority, computeAutoCheckedIds, hasVehicleNoneToday, isTaskVisible, savedManualCheckedIds,
  periodStarts, resolveFarmKinds, KST_OFFSET_MIN, type Freq,
} from '../_shared/checklist.ts';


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
// 최신 50건에서 질문에 나온 지역(region)을 찾는다. 지역 자료와 전국 자료는 따로 돌려준다
// (예전에는 지역 자료가 없으면 전국 자료를 같은 "지역 발생 현황" 섹션에 넣었다).
// 키가 없으면 null(섹션 없음), 조회에 실패하면 national에 "조회 실패"를 적는다.
type KahisResult = { local?: string; national?: string };
async function toolMafraOutbreakRisk(region: string): Promise<KahisResult | null> {
  const apiKey = Deno.env.get('MAFRA_API_KEY');
  if (!apiKey) return null;
  const failed: KahisResult = { national: '(KAHIS 조회 실패: 발생 정보를 확인할 수 없음. 발생이 없다는 뜻이 아님)' };
  try {
    const BASE = `http://211.237.50.150:7080/openapi/${apiKey}/json/Grid_20151204000000000316_1`;
    const r1 = await fetch(`${BASE}/1/1`, { signal: AbortSignal.timeout(5000) });
    if (!r1.ok) return failed;
    const j1 = await r1.json();
    const total: number = j1.Grid_20151204000000000316_1?.totalCnt ?? 0;
    if (total === 0) return { national: '전국 발생 기록 0건' };
    const start = Math.max(1, total - 49); // 최신 50건에서 지역 필터
    const r2 = await fetch(`${BASE}/${start}/${total}`, { signal: AbortSignal.timeout(5000) });
    if (!r2.ok) return failed;
    const j2 = await r2.json();
    const rows: any[] = j2.Grid_20151204000000000316_1?.row ?? [];
    if (rows.length === 0) return { national: '전국 발생 기록 0건' };
    const line = (r: any) => `${r.OCCRRNC_DE} ${r.LKNTS_NM} 발생 (${r.FARM_LOCPLC}, ${r.LVSTCKSPC_NM})`;
    const recent = (list: any[]) => list.slice(-5).reverse().map(line).join('\n');
    const result: KahisResult = { national: recent(rows) };
    if (region) {
      const local = rows.filter((r: any) => r.FARM_LOCPLC?.includes(region));
      result.local = local.length > 0 ? recent(local) : `최근 전국 발생 ${rows.length}건 중 ${region} 발생 없음`;
    }
    return result;
  } catch {
    return failed;
  }
}

// ── 평가 모드 ───────────────────────────────────────────────────
// x-eval-key 헤더가 EVAL_KEY 시크릿과 일치할 때만 body.eval 옵션을 받는다. 그 외에는 조용히 무시.
//   farmflow : 기존 파이프라인(도구 검색 + 답변 규칙). temperature만 바꿔 볼 수 있음
//   baseline : 도구·자료·답변 규칙 없이 질문만 Gemini에 보내는 순수 LLM 기준선
type EvalOptions = { condition: 'baseline' | 'farmflow'; useContext: boolean; temperature: number };

const DEFAULT_TEMPERATURE = 0.1;

// 요청 전체 시간 예산 (Codex 검수 #7): 도구(기록·지침·KAHIS)는 최대 20초까지만 기다리고 모인 것으로 답하며,
// 생성 모델은 요청 시작 후 60초 안에서만 부른다(_shared/llm.ts의 deadline). 예전 최악은 도구 + 20+20+45초였다.
const REQUEST_BUDGET_MS = 60_000;
const TOOLS_BUDGET_MS = 20_000;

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

// ── 임베딩: _shared/embed.ts(질문 임베딩 캐시, migration 016) ──────────

// ── 사용자 기록 로드 ────────────────────────────────────────────
// userId는 반드시 requireUser로 검증된 값만 넘길 것 (service role이라 RLS 미적용)
// 최근 7일 요약과 체크리스트(오늘/이번 주/이번 달) 판정에 필요한 기간만 한 번에 가져온다.
// 조회 실패는 null (0건인 []와 구분한다. 실패를 0건으로 보면 체크리스트가 전부 미완료로 보인다)
async function loadUserRecords(userId: string, now: Date): Promise<RecordRow[] | null> {
  const p = periodStarts(now, KST_OFFSET_MIN);
  const since = Math.min(p.month, p.week, p.day - 6 * DAY_MS);
  const { data, error } = await adminClient()
    .from('records')
    .select('type, title, created_at, form_data')
    .eq('user_id', userId)
    .gte('created_at', new Date(since).toISOString())
    .order('created_at', { ascending: false })
    .limit(500);
  if (error || !data) {
    console.error(`[consultant-rag] 기록 조회 실패: ${error?.message ?? 'no data'}`);
    return null;
  }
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
    const items = formatDayItems(dayRows);
    lines.push(`${kstDateLabel(start)}${i === 0 ? ' 오늘' : ''}: ${items || '기록 없음'}`);
  }
  if (lines.every(l => l.endsWith('기록 없음'))) lines.unshift('(조회는 성공했고 최근 7일 기록이 0건)');
  return lines.join('\n');
}

// ── Tool 1-1: 유형별 기록이 빠진 날 (최근 7일) — 모델이 날짜 표를 직접 세다 틀리지 않게 코드로 계산 ──
// 매일 하는 기록: 그 유형이 채우는 체크리스트 항목 중 일간 필수 항목이 있는 유형(소독·차량·건강)
const RECORD_TYPES: RecordTypeInfo[] = Object.entries(AUTO_CHECK_MAP).map(([type, ids]) => {
  const tasks = CHECK_TASKS.filter(t => ids.includes(t.id));
  return {
    type,
    fills: tasks.filter(t => t.freq === 'daily').map(t => t.title).slice(0, 3),
    daily: tasks.some(t => t.freq === 'daily' && t.mandatory),
  };
});
function toolRecordGaps(rows: RecordRow[], now: Date): string {
  const p = periodStarts(now, KST_OFFSET_MIN);
  const days = Array.from({ length: 7 }, (_, k) => 6 - k).map(i => {
    const start = p.day - i * DAY_MS;
    return { label: `${kstDateLabel(start)}${i === 0 ? ' 오늘' : ''}`, start, end: start + DAY_MS };
  });
  return buildRecordGaps(days, rows, RECORD_TYPES);
}

// v11: 최근 7일 범위 "11월 25일~12월 1일"(KST, 요일 없이). '이번 주' 질문에서 기간 규칙에 쓴다
function recentRangeLabel(now: Date): string {
  const p = periodStarts(now, KST_OFFSET_MIN);
  const md = (ms: number) => new Date(ms).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });
  return `${md(p.day - 6 * DAY_MS)}~${md(p.day)}`;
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
  // 기록으로 자동 판정한 항목 + 체크리스트 화면에서 직접 체크하고 저장한 항목(CCTV 정상 작동 확인 등)
  const done = computeAutoCheckedIds(rows, now, KST_OFFSET_MIN);
  for (const id of savedManualCheckedIds(rows, now, KST_OFFSET_MIN)) done.add(id);
  const vehicleNone = hasVehicleNoneToday(rows, now, KST_OFFSET_MIN);
  const visible = CHECK_TASKS.filter(t => isTaskVisible(t, { hasWorkers: false, vehicleNone, farmKinds: kinds }));

  const label: Record<Freq, string> = { daily: '일간(오늘)', weekly: '주간(이번 주 월요일부터)', monthly: '월간(이번 달)' };
  const fmt = (t: typeof CHECK_TASKS[number]) => {
    const tags = [CATEGORY_LABELS[t.category]];
    if (t.mandatory) tags.push('필수');
    // 감액 %는 별표 2(2026.4.21)에 직접 해당하는 항목만 있다(_shared/checklist.ts). 범위면 그대로(예: 10~60%)
    if (t.penalty) tags.push(`미이행 시 보상금 감액 위험 ${t.penalty.replace(/^-/, '')}`);
    return `${t.title}(${tags.join(', ')})`;
  };
  // 미완료는 우선순위 순으로 넣는다: 감액 % 큰 항목 → 감액 표시 없는 필수 항목 → 그 밖의 항목 (같으면 원래 순서)
  // 모델이 "감액 %가 큰 순서"를 스스로 고르지 못한 경우가 있어(2026-11-28 solar) 코드에서 정렬한다

  const blocks = (['daily', 'weekly', 'monthly'] as Freq[]).map(f => {
    const items = visible.filter(t => t.freq === f);
    const ok = items.filter(t => done.has(t.id));
    const todo = items.filter(t => !done.has(t.id)).sort(byPenaltyPriority);   // Array.sort는 안정 정렬. %가 없는 항목은 뒤로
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
// 지침 검색은 질문과 상관없이 항상 실행하고, 유사도가 기준값보다 낮은 조각은 버린다. 남은 게 없으면 지침 없이 답한다.
// 기준값 0.68 (RAG_MIN_SIMILARITY로 변경). 2026-11-28 평가 질문 10개로 정했다:
//   관련 있음 q05 0.827, q06 0.818, q02 0.780, q07 0.779, q10 0.748, q03 0.717, q04 0.707 (1위 유사도)
//   관련 없음 q08(사료비) 0.626, q01(체크리스트 질문) 0.671 → 모두 버려짐
//   예전에는 질문 키워드(법·규정·소독…)가 있을 때만 검색해서 "출입기록부" 같은 질문이 지침을 못 찾았다.
const DEFAULT_MIN_SIMILARITY = 0.68;
function minSimilarity(): number {
  const n = Number(Deno.env.get('RAG_MIN_SIMILARITY'));
  return Number.isFinite(n) && n > 0 && n < 1 ? n : DEFAULT_MIN_SIMILARITY;
}

// 체크리스트 항목 이름을 우선순위 순으로: 감액 % 큰 것 → 감액 표시 없는 필수 → 그 밖 (같으면 원래 순서)
// toolChecklist의 미완료 정렬과 같은 기준. 답의 "그 밖에 미완료:" 목록을 자를 때 쓴다(limitOtherIncomplete)
const PRIORITY_TITLES = [...CHECK_TASKS]
  .sort(byPenaltyPriority)
  .map(t => t.title);

// v6: 3 → 5. q07 정답 청크(구제역 SOP 2.10.6 소독조 2~3일 교체)가 상위 3개 밖이었다(2026-11-29). 기준값 거름은 그대로
const VECTOR_MATCH_COUNT = 5;

// v10: 보상금 질문은 COMPENSATION_QUERIES로 더 검색해 합친다(중복 제거, 유사도 순 — _shared/doc-merge.ts). 합친 뒤 최대 개수
const VECTOR_MATCH_LIMIT_EXPANDED = 11;   // 질문 5 + 검색 문장 1 + 키워드 5. 조각 하나 약 500자라 프롬프트 상한(16,000자) 안

async function searchRows(query: string, stats?: EmbedStats): Promise<DocRow[]> {
  const embedding = await embedQuery(query, stats);
  const { data, error } = await adminClient().rpc('search_legal_docs', {
    query_embedding: embedding,
    match_count: VECTOR_MATCH_COUNT,
  });
  if (error || !data) return [];
  return (data as any[]).map(row => ({
    id: row.id ?? null, source: String(row.source ?? ''), chunk: String(row.chunk ?? ''), similarity: Number(row.similarity ?? 0),
  }));
}

// 조문 문구 문자열 검색: 문구마다 가장 앞(id 순) 조각 하나. 유사도가 없으므로 기준값으로 두어 거르지 않게 한다
async function keywordRows(sourceLike: string, phrase: string, similarity: number): Promise<DocRow[]> {
  const { data, error } = await adminClient()
    .from('legal_docs')
    .select('id, source, chunk')
    .ilike('source', sourceLike)
    .ilike('chunk', `%${phrase}%`)
    .order('id', { ascending: true })
    .limit(1);
  if (error || !data) return [];
  return (data as any[]).map(row => ({ id: row.id ?? null, source: String(row.source ?? ''), chunk: String(row.chunk ?? ''), similarity }));
}

// extraQueries: 같이 검색할 문장, keywords: 조문 문구 문자열 검색(둘 다 실패해도 질문 검색 결과로 답한다).
// 질문 검색이 실패하면 오류를 그대로 던진다
async function toolVectorSearch(
  query: string, extraQueries: readonly string[] = [], keywords: readonly string[] = [], keywordSourceLike = '%',
  stats?: EmbedStats,
): Promise<{ text: string; sources: Source[] }> {
  const soft = <T,>(p: Promise<T[]>, what: string) => p.catch(e => {
    if (isRateLimitError(e)) throw e;
    console.error(`[consultant-rag] ${what} 실패: ${e?.message ?? e}`);
    return [] as T[];
  });
  const [main, ...extra] = await Promise.all([
    searchRows(query, stats),
    ...extraQueries.map(q => soft(searchRows(q, stats), '추가 검색')),
    ...keywords.map(k => soft(keywordRows(keywordSourceLike, k, minSimilarity()), '조문 문구 검색')),
  ]);
  const data = extra.length ? mergeDocRows(main, ...extra) : main;
  if (data.length === 0) return { text: '', sources: [] };
  const threshold = minSimilarity();
  // 추가 검색 문장마다 1순위는 남기고 나머지는 유사도 순(pickDocRows). 추가 검색이 없으면 예전과 같다
  const kept = extra.length
    ? pickDocRows([main, ...extra], VECTOR_MATCH_LIMIT_EXPANDED, threshold)
    : data.filter(row => row.similarity >= threshold).slice(0, VECTOR_MATCH_COUNT);
  console.log(JSON.stringify({ rag_vector: {
    threshold,
    expanded: extraQueries.length,
    kept: kept.map(r => Number(r.similarity.toFixed(4))),
    dropped: data.filter(r => r.similarity < threshold).map(r => Number(r.similarity.toFixed(4))),
  } }));
  if (kept.length === 0) return { text: '', sources: [] };
  const sources: Source[] = kept.map(row => ({
    source: String(row.source ?? ''),
    chunk: String(row.chunk ?? ''),
  }));
  const text = sources.map((s, i) => `[${i + 1}] ${normalizeLawText(s.chunk)}`).join('\n\n');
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

// ── v11: 관련성 판정 (자료가 한 종류뿐일 때, prompt.ts needsRelevanceCheck) ─────
// 자료로 질문의 일부라도 답할 수 있는가. 실패·시간 초과·알 수 없는 답이면 null(근거 답으로 둔다). 한도 초과(429)는 그대로 던진다
const RELEVANCE_BUDGET_MS = 10_000;
async function checkRelevance(question: string, tr: Record<string, string>, deadline: number): Promise<boolean | null> {
  try {
    const raw = await llmGenerate('text', 'consultant-rag:relevance', { parts: [{ text: buildRelevancePrompt(question, tr) }], maxOutputTokens: 20, temperature: 0, deadline });
    return parseRelevance(raw);
  } catch (e) {
    if (isRateLimitError(e)) throw e;
    console.error(`[consultant-rag] 관련성 판정 실패, 근거 답으로 진행: ${(e as Error)?.message ?? e}`);
    return null;
  }
}

// ── v12: 엄격 주제가 아닌 질문의 판정 (근거 판정 호출을 세 갈래로 확장, prompt.ts buildTopicPrompt) ─────
// A 자료로 답함 / B 공식 기준이 필요한데 자료 없음(일반 안내) / C 일반 지식. 실패하면 null(근거 답으로 둔다, v11과 같음)
async function checkTopic(question: string, tr: Record<string, string>, history: HistoryTurn[], deadline: number): Promise<TopicVerdict | null> {
  try {
    const raw = await llmGenerate('text', 'consultant-rag:topic', { parts: [{ text: buildTopicPrompt(question, tr, history) }], maxOutputTokens: 20, temperature: 0, deadline });
    return parseTopicVerdict(raw);
  } catch (e) {
    if (isRateLimitError(e)) throw e;
    console.error(`[consultant-rag] 주제 판정 실패, 근거 답으로 진행: ${(e as Error)?.message ?? e}`);
    return null;
  }
}

// ── v12: AI 일반 지식 모드 답변 ───────────────────────────────────
// 친근한 말투가 되도록 온도를 조금 올린다(평가 옵션의 온도와 상관없이 고정, 응답 knowledgeTemperature로 남김)
const KNOWLEDGE_TEMPERATURE = 0.4;
async function generateKnowledgeAnswer(question: string, farm: string | undefined, history: HistoryTurn[], todayLabel: string, deadline?: number): Promise<LlmResult & { removed: number }> {
  const prompt = buildKnowledgePrompt(question, farm, history, todayLabel);
  console.log(JSON.stringify({ consultant_prompt: { chars: prompt.length, estTokens: estimateTokens(prompt), version: CONSULTANT_PROMPT_VERSION, mode: 'knowledge' } }));
  const r = await llmGenerateDetailed('text', 'consultant-rag:knowledge', { parts: [{ text: prompt }], maxOutputTokens: 500, temperature: KNOWLEDGE_TEMPERATURE, deadline });
  const greetingless = r.text.replace(/^(아이고[,!\s]*|사장님[,!\s]*|안녕하세요[,!\s]*)+/g, '').trim();
  if (!greetingless) return { ...r, text: '답변을 생성할 수 없습니다.', removed: 0 };
  // 법 조항·과태료/보상금 숫자·병명이 든 문장과 모델이 붙인 경고 문장을 지우고, 안내 한 줄을 한 번만 붙인다
  const fin = finalizeKnowledgeAnswer(normalizePercentWords(greetingless), question);
  if (fin.removed.length) console.log(JSON.stringify({ consultant_knowledge_removed: fin.removed }));
  return { ...r, text: fin.text, removed: fin.removed.length };
}

// ── Reasoner: 도구 결과 종합 → 방역 컨설팅 답변 ──────────────────
async function callModelText(prompt: string, temperature: number, deadline?: number): Promise<LlmResult> {
  return await llmGenerateDetailed('text', 'consultant-rag', { parts: [{ text: prompt }], maxOutputTokens: 500, temperature, deadline });
}

// 평가용 기준선: 자료·규칙 없이 질문만 보낸다 (후처리도 하지 않음)
async function generateBaselineAnswer(question: string, temperature: number): Promise<LlmResult> {
  const r = await callModelText(question, temperature);
  return { ...r, text: r.text || '답변을 생성할 수 없습니다.' };
}

async function generateConsultantAnswer(
  question: string,
  toolResults: Record<string, string>,
  temperature: number = DEFAULT_TEMPERATURE,
  todayLabel: string = '',
  deadline?: number,
  opts: PromptOptions = {},
): Promise<LlmResult & { basis: AnswerBasis; generalRemoved: number }> {
  const prompt = buildConsultantPrompt(question, toolResults, todayLabel, opts);
  const rq = opts.ruleText ?? question;   // v12: 후속 질문이면 직전 질문과 합친 글로 규칙을 판별한다
  // 프롬프트 길이 로그 (대체 모델 gemma-4-31b-it 분당 16K 토큰 한도 확인용)
  console.log(JSON.stringify({ consultant_prompt: { chars: prompt.length, estTokens: estimateTokens(prompt), version: CONSULTANT_PROMPT_VERSION } }));

  const r = await callModelText(prompt, temperature, deadline);
  const greetingless = r.text.replace(/^(아이고[,!\s]*|사장님[,!\s]*|안녕하세요[,!\s]*)+/g, '').trim();
  // v6: "그 밖에 미완료:" 목록은 감액 비율이 큰 순으로 최대 3개 (모델이 길게 써도 코드에서 자른다)
  // v11: 빠진 날 질문에는 "그 밖에 미완료:" 줄을 붙이지 않는다(묻지 않은 목록)
  let limited = stripOtherIncompleteForGaps(limitOtherIncomplete(greetingless, PRIORITY_TITLES), rq);
  // v11: 증상 질문 답에서 질문에 없는 병명을 지운다(진단 금지 규칙을 코드로 한 번 더). 자료 이름 앞 병명·신고 문장의 병명은 병명만,
  // 증상을 병과 연결하는 문장은 통째로(_shared/grounding.ts dropDiseaseSentences)
  if (mentionsSymptom(rq)) {
    const d = dropDiseaseSentences(limited, question);
    if (d.removed.length || d.edited.length) console.log(JSON.stringify({ consultant_disease_removed: d.removed, consultant_disease_edited: d.edited }));
    limited = d.text;
  }
  // v11: 일반 안내 모드 판정과 정리(접두 문장을 맨 앞에, 숫자·병명 문장 삭제). 자료가 하나도 없으면 코드가 일반 안내로 정한다
  if (!limited) return { ...r, text: '답변을 생성할 수 없습니다.', basis: 'grounded', generalRemoved: 0 };
  const fin = finalizeAnswerBasis(limited, { forcedGeneral: isForcedGeneral(toolResults), question });
  if (fin.removed.length) console.log(JSON.stringify({ consultant_general_removed: fin.removed }));
  return { ...r, text: fin.basis === 'grounded' ? normalizePercentWords(fin.text) : fin.text, basis: fin.basis, generalRemoved: fin.removed.length };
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

  const startedAt = Date.now();
  const embedStats = newEmbedStats();   // 이 요청에서 쓴 임베딩 수(API·캐시). 응답 embedUsage
  try {
    const body = await req.json();
    const question = clampQuestion(body?.question);   // 1,000자 상한 (prompt.ts)
    if (!question) throw new Error('질문이 없습니다.');
    const evalOpts = parseEvalOptions(req, body?.eval);
    // v12: 직전 대화(앱이 최근 2턴을 보냄). 후속 질문이면 직전 질문과 합친 글로 주제를 정하고 검색한다. 없으면 질문 그대로(v11과 같음)
    const history = clampHistory(body?.history);
    const topic = topicText(question, history);
    const temperature = evalOpts?.temperature ?? DEFAULT_TEMPERATURE;

    // 평가 기준선: 도구·자료·규칙 없이 바로 답변
    if (evalOpts && !evalOpts.useContext) {
      const r = await generateBaselineAnswer(question, temperature);
      return respond({ answer: r.text, provider: r.provider, model: r.model, modelFallback: r.fallback, promptVersion: 'baseline', sources: [], toolsUsed: [], eval: evalOpts });
    }

    // Step 1: Plan
    const planResult = plan(topic);
    const now = new Date();

    // Step 2: Execute tools in parallel
    // 농장 정보(축종·두수)는 항상, 체크리스트 현황은 농장 상태·할 일을 묻는 질문에만 포함한다(v4).
    const toolResults: Record<string, string> = {};
    let sources: Source[] = [];

    // v4: 체크리스트 현황·최근 7일 기록은 질문이 우리 농장의 상태·기록·할 일을 물을 때만 넣는다(prompt.ts asksAboutFarm).
    // 농장 정보(축종·두수)는 항상 넣는다.
    const aboutFarm = asksAboutFarm(topic);
    const useRecords = planResult.useRecords && aboutFarm;
    const farmTask = (async () => {
      const [rows, farm] = await Promise.all([
        aboutFarm ? loadUserRecords(userId, now) : Promise.resolve([] as RecordRow[]),
        toolFarmProfile(userId),
      ]);
      toolResults.farm = farm.text;
      if (!aboutFarm) return;
      if (rows === null) {
        // 조회 실패: 0건·미완료로 보이지 않게 실패라고 적는다
        toolResults.checklist = '(조회 실패: 방역 기록을 불러오지 못해 체크리스트 완료 여부를 확인할 수 없음. 미완료라는 뜻이 아님)';
        if (useRecords) toolResults.records = '(조회 실패: 최근 7일 방역 기록을 불러오지 못함. 기록이 0건이라는 뜻이 아님)';
        return;
      }
      toolResults.checklist = toolChecklist(rows, farm.kinds, now);
      if (useRecords) {
        toolResults.records = toolRecentRecords(rows, now);
        toolResults.recordGaps = toolRecordGaps(rows, now);
        toolResults.recordRange = recentRangeLabel(now);
      }
    })();

    const promises: Promise<void>[] = [farmTask];
    // 지침 검색은 항상 (유사도 기준값으로 거른다). planResult.useVector는 기록 조회 판단에만 쓰인다
    {
      // 항상 실행하므로, 임베딩 한도(하루 1,000건) 등으로 실패해도 답변 전체를 막지 않고 지침 없이 답한다
      const comp = asksAboutCompensation(topic);
      // v11: "소독 얼마에요?"처럼 비용인지 과태료인지 모르는 질문은 과태료 쪽 근거도 찾는다
      const extraQueries = [...(comp ? COMPENSATION_QUERIES : []), ...(isAmbiguousAmount(topic) ? [ambiguousFineQuery(topic)] : [])];
      promises.push(toolVectorSearch(topic, extraQueries, comp ? COMPENSATION_KEYWORDS : [], COMPENSATION_SOURCE_LIKE, embedStats).then(r => {
        if (r.text) toolResults.vector = r.text;
        // v13: 보상금 질문이면 프롬프트에 시행 예정 섹션이 들어가므로 화면의 참고 자료에도 함께 보여 준다
        sources = comp && r.text ? [...r.sources, { source: UPCOMING_COMPENSATION_SOURCE, chunk: UPCOMING_COMPENSATION_TEXT }] : r.sources;
      }).catch(e => { console.error(`[consultant-rag] 지침 검색 실패, 지침 없이 답함: ${e?.message ?? e}`); }));
    }
    if (planResult.useKahis) {
      promises.push(toolMafraOutbreakRisk(planResult.region).then(r => {
        if (r?.local) toolResults.kahisLocal = r.local;
        if (r?.national) toolResults.kahisNational = r.national;
      }));
    }

    // 도구는 TOOLS_BUDGET_MS까지만 기다린다. 늦은 도구는 빼고 답한다(프롬프트는 이 시점의 결과로 만든다)
    let toolsTimer: ReturnType<typeof setTimeout> | undefined;
    const toolsDone = await Promise.race([
      Promise.all(promises).then(() => true),
      new Promise<boolean>((resolve) => { toolsTimer = setTimeout(() => resolve(false), TOOLS_BUDGET_MS); }),
    ]);
    clearTimeout(toolsTimer);
    if (!toolsDone) console.error(`[consultant-rag] 도구가 ${TOOLS_BUDGET_MS}ms 안에 끝나지 않아 모인 결과로 답함: ${Object.keys(toolResults).join(',')}`);
    let snapshot: Record<string, string> = { ...toolResults };

    // v11: 지침 자료만 있으면 질문에 답할 수 있는 자료인지 따로 판정하고, 아니면 그 자료를 빼고 일반 안내로 답한다.
    // 농장 기록만 있으면 금액을 물을 때만 일반 안내(prompt.ts farmOnlyGeneral)
    let relevance: boolean | null | undefined;
    // v12: 엄격 주제(규칙)이거나 발생 자료가 있으면 v11과 같은 경로. 아니면 세 갈래 판정 한 번(지침 자료가 없으면 호출 없이 일반 지식)
    // 비용·가격, 제품 고르기·구매는 판정 없이 일반 지식(prompt.ts knowledgeRule)
    const strict = strictReason(topic);
    const kRule = strict ? null : knowledgeRule(topic);
    let topicVerdict: TopicVerdict | null | undefined;
    let knowledge = false;
    if (!strict && !snapshot.kahisLocal && !snapshot.kahisNational) {
      if (kRule) {
        topicVerdict = 'knowledge';
      } else if (snapshot.vector) {
        topicVerdict = await checkTopic(question, snapshot, history, Math.min(Date.now() + RELEVANCE_BUDGET_MS, startedAt + REQUEST_BUDGET_MS));
      } else {
        topicVerdict = 'knowledge';
      }
      console.log(JSON.stringify({ consultant_topic: { topicVerdict, knowledgeRule: kRule, tools: Object.keys(snapshot), followUp: topic !== question } }));
      if (topicVerdict === 'strictGeneral') {
        snapshot = generalContext(snapshot) as Record<string, string>;
        sources = [];
      } else if (topicVerdict === 'knowledge') {
        knowledge = true;
        sources = [];
      }
    } else if (farmOnlyGeneral(snapshot, topic)) {
      relevance = false;
      console.log(JSON.stringify({ consultant_relevance: { relevance, rule: 'farmOnlyGeneral', tools: Object.keys(snapshot) } }));
      snapshot = generalContext(snapshot) as Record<string, string>;
      sources = [];
    } else if (needsRelevanceCheck(snapshot, topic)) {
      relevance = await checkRelevance(question, snapshot, Math.min(Date.now() + RELEVANCE_BUDGET_MS, startedAt + REQUEST_BUDGET_MS));
      console.log(JSON.stringify({ consultant_relevance: { relevance, tools: Object.keys(snapshot) } }));
      if (relevance === false) {
        snapshot = generalContext(snapshot) as Record<string, string>;
        sources = [];
      }
    }

    // Step 3: Reason & generate
    const today = kstDateLabel(now.getTime());
    const r: LlmResult & { basis: AnswerBasis; generalRemoved: number; knowledgeRemoved?: number } = knowledge
      ? await generateKnowledgeAnswer(question, snapshot.farm, history, today, startedAt + REQUEST_BUDGET_MS)
          .then((k) => ({ ...k, basis: 'knowledge' as AnswerBasis, generalRemoved: 0, knowledgeRemoved: k.removed }))
      : await generateConsultantAnswer(question, snapshot, temperature, today, startedAt + REQUEST_BUDGET_MS, { history, ruleText: topic });

    return respond({
      answer: r.text,
      provider: r.provider,      // 실제로 답한 공급자 (ysai | gemini)
      model: r.model,            // 실제로 답한 생성 모델 (평가 CSV의 model 열)
      modelFallback: r.fallback, // 대체 모델로 답했는지
      promptVersion: CONSULTANT_PROMPT_VERSION,   // 평가용 고정 버전 (prompt.ts)
      basis: r.basis,     // v11: 'grounded'(자료 근거) | 'general'(일반 안내 — 화면은 "참고한 지침" 대신 "일반 안내")
      generalRemoved: r.generalRemoved,   // 일반 안내에서 숫자·병명 때문에 지운 문장 수(확인용)
      relevance,          // 관련성 판정 결과(true/false, 실패면 null, 판정 안 함이면 없음 — 확인용)
      strictReason: strict,   // v12: 엄격 모드로 정한 규칙(law·disease·farm 등), 엄격 주제가 아니면 null
      topicVerdict,       // v12: 세 갈래 판정(grounded·strictGeneral·knowledge, 실패면 null, 판정 안 함이면 없음)
      knowledgeRule: kRule,   // v12: 판정 없이 일반 지식으로 보낸 규칙(cost·purchase), 아니면 null
      ...(knowledge ? { knowledgeRemoved: r.knowledgeRemoved ?? 0, knowledgeTemperature: KNOWLEDGE_TEMPERATURE } : {}),
      followUp: topic !== question,   // v12: 직전 질문과 합쳐 주제를 정했는지
      sources: r.basis === 'grounded' ? sources : [],   // 답변 생성에 참고한 지침 조각 [{ source, chunk }]. 일반 안내는 자료를 쓰지 않았으므로 비움
      toolsUsed: Object.keys(snapshot),
      embedUsage: embedStats,   // 임베딩 API 호출 수와 캐시 적중 수(회귀 평가가 회차마다 센다)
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
