// 방역 체크리스트 항목 정의와 완료 판정 (단일 소스)
// - 클라이언트(src/app/checklist.tsx)와 Edge Function(consultant-rag)이 함께 쓴다.
// - Deno와 Metro 양쪽에서 import되므로 외부 import·플랫폼 전역(Deno, window 등)을 쓰지 말 것.
//   클라이언트: import ... from '../../supabase/functions/_shared/checklist'
//   Edge Function: import ... from '../_shared/checklist.ts'

export type Freq = 'daily' | 'weekly' | 'monthly';
export type CheckCategory =
  | 'disinfection' | 'vehicle' | 'facility' | 'record' | 'pest' | 'health' | 'worker' | 'education';
// barns.kind / profiles.farm_types에 저장되는 값 그대로 (add-barn.tsx, edit-barn.tsx, farm-setup.tsx와 동일)
export type Species = '소' | '돼지' | '닭' | '오리' | '염소·양' | '기타';

export interface CheckTaskDef {
  id: string;
  freq: Freq;
  category: CheckCategory;
  title: string;
  desc: string;
  mandatory: boolean;
  // 보상금 감액 (가축전염병 예방법 시행령 [별표 2] 2026.4.21 개정 기준, 2026-11-29 정리)
  // 그 항목을 하지 않은 것이 별표 2의 감액 사유에 직접 해당할 때만 둔다. 범위면 '-10~60%'(정렬은 가장 낮은 값)
  penalty?: string;
  penaltyBasis?: string;   // 별표 2 근거 (예: '제2호파목 소독 미실시')
  penaltyNote?: string;    // 감액 %를 뺀 항목의 화면 안내 (예전에 %가 붙어 있던 항목)
  link?: string;
  species?: Species[];   // 해당 축종 전용 항목. 없으면 모든 축종 공통
}

// 기록 type → 자동 체크되는 항목 id
export const AUTO_CHECK_MAP: Record<string, string[]> = {
  '소독':   ['d1', 'd2', 'd3', 'd4', 'r2'],
  '차량':   ['v1', 'v2'],          // v3는 방문자 기록으로 분리
  '방문자': ['v3'],
  '건강':   ['h1', 'h2', 'r1'],
  '근로자': ['w1', 'w2'],
  '교육':   ['e1', 'e2', 'e3', 'w3'],
  '점검':   ['f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'm1', 'm2', 'm3', 'p1', 'p2', 'p3'],
};

export const CATEGORY_LABELS: Record<CheckCategory, string> = {
  disinfection: '소독',
  vehicle:      '차량 출입',
  facility:     '시설 점검',
  record:       '기록 작성',
  pest:         'LSD 방제',
  health:       '가축 건강',
  worker:       '근로자 관리',
  education:    '교육',
};

// 감액 비율(정렬·합계용): penalty의 가장 낮은 값. 없으면 0 ('-10~60%' → 10)
// consultant-rag의 미완료 정렬, 체크리스트 화면 합계, scripts/check-regression.mjs가 같은 값을 쓴다
export function penaltyMinPct(t: Pick<CheckTaskDef, 'penalty'>): number {
  const m = t.penalty?.match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

// 우선순위: 감액 % 큰 것 → 감액 없는 필수 → 그 밖 (같으면 원래 순서). Array.sort는 안정 정렬
export function byPenaltyPriority(a: CheckTaskDef, b: CheckTaskDef): number {
  return (penaltyMinPct(b) - penaltyMinPct(a)) || (Number(!!b.mandatory) - Number(!!a.mandatory));
}

export const CHECK_TASKS: CheckTaskDef[] = [
  // ── 일간 ──────────────────────────────────────────────────────────────────
  { id: 'h1', freq: 'daily', category: 'health',       title: '가축 건강 일일 점검',        desc: '폐사·이상 행동·발열·기침·설사 여부 확인',           mandatory: true,  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/health-check' },
  { id: 'h2', freq: 'daily', category: 'health',       title: '폐사 개체 기록 및 신고',      desc: '폐사 발생 시 개체 수·처리 방법·시각 기록',          mandatory: true,  penalty: '-10~60%', penaltyBasis: '제2호자목 신고 지연(다음날 10%~4일 이후 40%)·미신고 60%', link: '/health-check' },
  { id: 'd1', freq: 'daily', category: 'disinfection', title: '소독조 소독액 농도 확인',      desc: '적정 희석 배수 (제조사 권고 기준)',                 mandatory: true,  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/camera' },
  { id: 'd2', freq: 'daily', category: 'disinfection', title: '출입구 소독시설 가동 기록',    desc: '가동 시작·종료 시각 및 소독액 교체 기록',           mandatory: true,                  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/camera' },
  { id: 'd3', freq: 'daily', category: 'disinfection', title: '전실(前室) 소독 현황 점검',    desc: '전실 내 보호복·장화 비치 및 상태 확인',             mandatory: true,  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/camera' },
  { id: 'd4', freq: 'daily', category: 'disinfection', title: '축사 내부 분무 소독',          desc: '매일 1회 이상 내부 소독 실시',                     mandatory: false, penalty: '-5%', penaltyBasis: '제2호파목 소독 미실시', link: '/camera' },
  { id: 'v1', freq: 'daily', category: 'vehicle',      title: '사료 차량 출입 기록',          desc: '차량번호, 기사명, 방문 목적, 출입 시각',           mandatory: true,  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/camera' },
  { id: 'v2', freq: 'daily', category: 'vehicle',      title: '차량 하부 소독 실시',          desc: '소독조 통과 또는 직접 분무 후 진입',               mandatory: true,  penalty: '-5%', penaltyBasis: '제2호파목 소독 미실시', link: '/camera' },
  { id: 'v3', freq: 'daily', category: 'vehicle',      title: '수의사·외부 방문자 기록',      desc: '방문자 성명, 연락처, 방문 목적, 방역복 착용 여부', mandatory: false,                 link: '/camera' },
  { id: 'f1', freq: 'daily', category: 'facility',     title: 'CCTV 정상 작동 확인',          desc: '출입구·소독시설 촬영 구역 영상 점검',               mandatory: true,                  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/(tabs)/cctv' },
  { id: 'f5', freq: 'daily', category: 'facility',     title: '분뇨 적치 상태 확인',          desc: '분뇨 넘침, 유출 등 위생 상태 점검',               mandatory: false,                 link: '/camera' },
  { id: 'f6', freq: 'daily', category: 'facility',     title: '사료 유출·야생동물 흔적 확인',  desc: '사료 보관 상태 및 설치류·야생동물 침입 흔적',       mandatory: false,                 link: '/camera' },
  { id: 'r1', freq: 'daily', category: 'record',       title: '일일 예찰 기록 작성',          desc: '예찰(가축 상태를 매일 살펴보기): 행동 이상, 사료 섭취량, 폐사 여부 등',         mandatory: true,  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/health-check' },
  { id: 'r2', freq: 'daily', category: 'record',       title: '소독 일지 작성',               desc: '소독 약품명, 희석 농도, 실시 시각 기록',           mandatory: true,                  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님 · 소독실시기록부를 갖추지 않으면 과태료 대상(시행령 별표 3 고목)', link: '/camera' },
  { id: 'w1', freq: 'daily', category: 'worker',       title: '외국인 근로자 입장 확인',       desc: '신규 입장 여부 및 교육 이수 상태 확인',             mandatory: false,                 link: '/workers' },
  { id: 'w2', freq: 'daily', category: 'worker',       title: '방역수칙 준수 여부 확인',       desc: '방역복 착용, 소독 절차 이행 여부',                 mandatory: false,                 link: '/workers' },

  // ── 주간 ──────────────────────────────────────────────────────────────────
  { id: 'f2', freq: 'weekly', category: 'facility', title: '울타리·방조망 파손 여부 확인',   desc: '외부 야생동물 침입 차단 시설 점검',       mandatory: false,                 link: '/camera' },
  { id: 'f3', freq: 'weekly', category: 'facility', title: '오폐수 처리시설 점검',           desc: '누수, 악취, 처리 용량 이상 여부 확인',   mandatory: false,                 link: '/camera' },
  { id: 'f4', freq: 'weekly', category: 'facility', title: '신발소독조·대인소독시설 점검',   desc: '소독액 교체 및 시설 정상 작동 여부',     mandatory: true,  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/camera' },
  { id: 'f7', freq: 'weekly', category: 'facility', title: '차량소독시설 상태 점검',         desc: '소독 분무 노즐·압력·소독액 교체 확인',   mandatory: true,                  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/camera' },
  { id: 'v4', freq: 'weekly', category: 'vehicle',  title: '출입 인력·차량 사전등록 확인',   desc: '대형 산란계 농장은 상하차반·백신접종반을 방문 7일 전에 미리 등록해요(26/27 겨울철 특별방역대책). 등록을 마쳤으면 정상', mandatory: false, penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', species: ['닭'] },
  { id: 'p1', freq: 'weekly', category: 'pest',     title: '모기·파리 방충망 점검',          desc: '축사 창문·통기구 방충망 파손 여부 확인', mandatory: true,  penaltyNote: '보상금 감액 기준에 직접 해당하는 항목 아님', link: '/camera', species: ['소'] },
  { id: 'p2', freq: 'weekly', category: 'pest',     title: '살충제 살포 (금요일 권장)',        desc: '축사 내·외부 흡혈 곤충 구제약 분무',     mandatory: false, penalty: '-5%', penaltyBasis: '제2호파목 곤충 미제거', link: '/camera', species: ['소'] },
  // p3: 모든 축종 공통이라 'LSD 방제'(소 전용) 대신 시설 점검
  { id: 'p3', freq: 'weekly', category: 'facility', title: '쥐약·포획 장치 점검',            desc: '설치류 먹이통 상태 및 포획 여부 확인',   mandatory: false, penalty: '-5%', penaltyBasis: '제2호파목 쥐 미제거', link: '/camera' },
  { id: 'w3', freq: 'weekly', category: 'worker',   title: '외국인 근로자 방역교육 실시',      desc: '주간 방역수칙 재교육 및 이해도 점검',     mandatory: false, penalty: '-10%', penaltyBasis: '제2호바목1) 외국인 근로자 예방 교육 미이행', link: '/education' },

  // ── 월간 ──────────────────────────────────────────────────────────────────
  { id: 'e1', freq: 'monthly', category: 'education', title: '방역교육 실시',          desc: '월 1회 이상 방역 관련 교육 기록 필수',       mandatory: false, link: '/education' },
  { id: 'e2', freq: 'monthly', category: 'education', title: '안전교육 실시',          desc: '농작업 안전사고 예방 교육 기록',             mandatory: false, link: '/education' },
  { id: 'e3', freq: 'monthly', category: 'education', title: '교육 증빙 자료 정리',    desc: '교육일지, 출석부, 사진, 전자서명 보관',       mandatory: false, link: '/education' },
  { id: 'm1', freq: 'monthly', category: 'facility',  title: '방역 자체점검',          desc: '시설 적정성·기록 적정성·법령 준수 여부 종합', mandatory: false, link: '/camera' },
  { id: 'm2', freq: 'monthly', category: 'facility',  title: '전실·소독시설 유지보수',  desc: '노후 부품 교체, 누수 보수, 소독조 청소',     mandatory: false, link: '/camera' },
  { id: 'm3', freq: 'monthly', category: 'facility',  title: 'CCTV·급수시설 점검',    desc: 'CCTV 녹화 상태, 저장 용량, 급수 이상 여부', mandatory: false, link: '/camera' },
];

// ── 축종 필터 ────────────────────────────────────────────────────────────────
// farmKinds: 사용자 축사(barns.kind)의 축종 집합. 축사가 없으면 profiles.farm_types. 둘 다 없으면 null → 전체 표시
export function matchesSpecies(task: Pick<CheckTaskDef, 'species'>, farmKinds: Set<string> | null): boolean {
  if (!task.species || farmKinds === null) return true;
  return task.species.some(k => farmKinds.has(k));
}

export function resolveFarmKinds(barnKinds: (string | null | undefined)[], profileFarmTypes: unknown): Set<string> | null {
  const fromBarns = barnKinds.filter((k): k is string => !!k);
  if (fromBarns.length > 0) return new Set(fromBarns);
  const fromProfile = Array.isArray(profileFarmTypes)
    ? profileFarmTypes.filter((k): k is string => typeof k === 'string' && !!k)
    : [];
  return fromProfile.length > 0 ? new Set(fromProfile) : null;
}

export type VisibilityOptions = {
  hasWorkers: boolean | null;   // 외국인 근로자 고용 여부(true일 때만 근로자 항목 표시)
  vehicleNone: boolean;         // 오늘 차량 출입 없음 → 차량 항목 숨김
  farmKinds: Set<string> | null;
};

export function isTaskVisible(t: Pick<CheckTaskDef, 'category' | 'species'>, o: VisibilityOptions): boolean {
  return (t.category !== 'worker' || o.hasWorkers === true)
    && (t.category !== 'vehicle' || !o.vehicleNone)
    && matchesSpecies(t, o.farmKinds);
}

// ── 기간 계산 ────────────────────────────────────────────────────────────────
// utcOffsetMinutes: 기준 시간대의 UTC 오프셋(KST = 540). 클라이언트는 기기 시간대를 넘긴다.
// Edge Function 런타임은 UTC이므로 서버 쪽(consultant-rag, send-push)은 KST_OFFSET_MIN을 넘긴다.
export const KST_OFFSET_MIN = 540;
const DAY_MS = 24 * 60 * 60 * 1000;

export type PeriodStarts = { day: number; nextDay: number; week: number; month: number };

export function periodStarts(now: Date, utcOffsetMinutes: number): PeriodStarts {
  const shift = utcOffsetMinutes * 60 * 1000;
  const local = new Date(now.getTime() + shift);   // UTC 필드로 현지 날짜를 읽기 위한 이동
  const y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
  const day = Date.UTC(y, m, d) - shift;
  const dow = local.getUTCDay();                    // 0=일
  const week = day - ((dow + 6) % 7) * DAY_MS;      // 이번 주 월요일 00:00
  const month = Date.UTC(y, m, 1) - shift;
  return { day, nextDay: day + DAY_MS, week, month };
}

function inPeriod(freq: Freq, t: number, p: PeriodStarts): boolean {
  if (freq === 'daily') return t >= p.day && t < p.nextDay;
  if (freq === 'weekly') return t >= p.week;
  return t >= p.month;
}

// ── 완료 판정 ────────────────────────────────────────────────────────────────
// form_data.checklist_item이 있으면 그 항목만, 없으면 AUTO_CHECK_MAP[type]으로, 항목 주기 안의 기록만 센다.
export type ChecklistRecord = { type: string; created_at: string; form_data?: unknown };

export function computeAutoCheckedIds(
  records: ChecklistRecord[],
  now: Date,
  utcOffsetMinutes: number,
): Set<string> {
  const p = periodStarts(now, utcOffsetMinutes);
  const freqOf: Record<string, Freq> = {};
  CHECK_TASKS.forEach(t => { freqOf[t.id] = t.freq; });

  const ids = new Set<string>();
  for (const r of records) {
    const t = new Date(r.created_at).getTime();
    if (Number.isNaN(t)) continue;
    const itemId = (r.form_data as { checklist_item?: unknown } | null | undefined)?.checklist_item;
    const candidates = typeof itemId === 'string' && itemId ? [itemId] : (AUTO_CHECK_MAP[r.type] ?? []);
    for (const id of candidates) {
      const freq = freqOf[id];
      if (freq && inPeriod(freq, t, p)) ids.add(id);
    }
  }
  return ids;
}

// ── 직접 체크한 항목 (기록으로 자동 판정할 수 없는 항목) ─────────────────────
// 체크리스트 화면의 "저장"은 type '체크리스트' 기록의 form_data.notes(JSON)에 completedIds를 남긴다.
// 예전에는 이 값을 다시 읽지 않아 새로고침하면 직접 체크한 항목이 풀렸다(QA, 2026-11-30).
// 항목 주기 안에서 가장 최근에 저장한 체크리스트(같은 주기)의 completedIds에 있으면 완료로 본다.
// 저장 기록이 같은 주기에 여럿이면 최신 것만 본다(체크를 풀고 다시 저장하면 풀린다).
// v4(2026-12-06): 산란계 출입 인력·차량 사전등록 확인도 직접 체크(기록 유형으로 자동 체크할 수 없음)
export const MANUAL_CHECK_IDS: readonly string[] = ['f1', 'v4'];

export function savedManualCheckedIds(
  records: ChecklistRecord[],
  now: Date,
  utcOffsetMinutes: number,
): Set<string> {
  const p = periodStarts(now, utcOffsetMinutes);
  const latest: Partial<Record<Freq, { t: number; ids: string[] }>> = {};
  for (const r of records) {
    if (r.type !== '체크리스트') continue;
    const t = new Date(r.created_at).getTime();
    if (Number.isNaN(t)) continue;
    const notes = (r.form_data as { notes?: unknown } | null | undefined)?.notes;
    if (typeof notes !== 'string' || !notes) continue;
    let parsed: { freq?: unknown; completedIds?: unknown };
    try { parsed = JSON.parse(notes); } catch { continue; }
    const freq = parsed?.freq;
    if (freq !== 'daily' && freq !== 'weekly' && freq !== 'monthly') continue;
    if (!inPeriod(freq, t, p)) continue;
    const ids = Array.isArray(parsed.completedIds) ? parsed.completedIds.filter((x): x is string => typeof x === 'string') : [];
    const prev = latest[freq];
    if (!prev || t > prev.t) latest[freq] = { t, ids };
  }
  const out = new Set<string>();
  for (const id of MANUAL_CHECK_IDS) {
    const task = CHECK_TASKS.find(x => x.id === id);
    const saved = task ? latest[task.freq] : undefined;
    if (saved && saved.ids.includes(id)) out.add(id);
  }
  return out;
}

// 직접 체크하는 항목은 정상/이상 결과를 골라야 완료다(2026-11-30). 저장 기록 notes.results에 { 항목 id: 'normal' | 'abnormal' }.
// 화면은 이 결과로 체크를 되살리고, 결과가 없는 예전 저장은 미완료로 본다. 앱은 결과를 고른 항목만 completedIds에 넣으므로
// savedManualCheckedIds(consultant-rag가 쓰는 판정)와 어긋나지 않는다
export type ManualResult = 'normal' | 'abnormal';
export const RESULT_REQUIRED_IDS: readonly string[] = ['f1', 'v4'];

export function savedManualResults(
  records: ChecklistRecord[],
  now: Date,
  utcOffsetMinutes: number,
): Map<string, ManualResult> {
  const p = periodStarts(now, utcOffsetMinutes);
  const latest: Partial<Record<Freq, { t: number; results: Record<string, unknown>; ids: string[] }>> = {};
  for (const r of records) {
    if (r.type !== '체크리스트') continue;
    const t = new Date(r.created_at).getTime();
    if (Number.isNaN(t)) continue;
    const notes = (r.form_data as { notes?: unknown } | null | undefined)?.notes;
    if (typeof notes !== 'string' || !notes) continue;
    let parsed: { freq?: unknown; completedIds?: unknown; results?: unknown };
    try { parsed = JSON.parse(notes); } catch { continue; }
    const freq = parsed?.freq;
    if (freq !== 'daily' && freq !== 'weekly' && freq !== 'monthly') continue;
    if (!inPeriod(freq, t, p)) continue;
    const prev = latest[freq];
    if (!prev || t > prev.t) {
      const results = parsed.results && typeof parsed.results === 'object' ? parsed.results as Record<string, unknown> : {};
      const ids = Array.isArray(parsed.completedIds) ? parsed.completedIds.filter((x): x is string => typeof x === 'string') : [];
      latest[freq] = { t, results, ids };
    }
  }
  const out = new Map<string, ManualResult>();
  for (const id of RESULT_REQUIRED_IDS) {
    const task = CHECK_TASKS.find(x => x.id === id);
    const saved = task ? latest[task.freq] : undefined;
    const v = saved?.results[id];
    if (saved && saved.ids.includes(id) && (v === 'normal' || v === 'abnormal')) out.set(id, v);
  }
  return out;
}

// 오늘 '차량없음' 기록이 있으면 차량 항목을 숨긴다(클라이언트의 "오늘 차량 출입 없음" 토글이 만드는 기록)
export function hasVehicleNoneToday(records: ChecklistRecord[], now: Date, utcOffsetMinutes: number): boolean {
  const p = periodStarts(now, utcOffsetMinutes);
  return records.some(r => {
    const t = new Date(r.created_at).getTime();
    return r.type === '차량없음' && t >= p.day && t < p.nextDay;
  });
}
