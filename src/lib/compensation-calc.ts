// 보상금 시뮬레이션 계산 (순수 함수, 외부 import 없음 — scripts/test-compensation.mjs가 Node로 테스트)
// 가축전염병 예방법 시행령 [별표 2] 보상금의 지급 및 감액 기준(2026.4.21 개정). 원문 문장은 DEVLOG 2026-11-29 참고.
//
// 체크리스트(_shared/checklist.ts)와 같은 원칙: 감액 사유는 "기록이 없음"이 아니라 별표 2에 적힌 행위로 고른다.
// 앱 기록은 판단을 돕는 안내로만 쓴다(기록이 없으면 실제 평가에서 미실시로 판단될 수 있음).
// 경감(제3호)은 넣지 않는다 → 참고용 추정
//
// 발생 여부(2026-11-30, 사용자가 고름)
//   outbreak: 우리 농장에서 감염가축이 발견됨 → 제2호나목 20% 감액을 더한다.
//             나목 단서(구제역 백신 항원·항체양성률 요건을 갖추면 감염되지 않은 가축은 감액하지 않을 수 있음)는
//             계산에 넣지 않고 화면 안내로만 둔다("않을 수 있다"라 재량이고 요건을 앱이 확인할 수 없음)
//   none:     감염가축이 발견되지 않음(예방적 살처분 등) → 나목은 해당 없고, 제2호 단서에 따라
//             바목~버목 감액(여기의 파목·카목)도 적용하지 않는다
//   unknown:  아직 고르지 않음 → 나목은 넣지 않고 고른 행위만 계산(예전과 같음)

export type Deduct = number | 'all';   // 'all' = 가축평가액의 전액 감액

export interface PenaltyAct {
  id: string;
  title: string;
  detail: string;
  deduct: Deduct;
  basis: string;           // 별표 2 근거(호·목)
  // 제2호 단서 대상(바목~버목): 감염가축이 발견되지 않으면 적용하지 않는다
  outbreakOnly: boolean;
  hint?: { recordType: string; windowDays: number; label: string };   // 판단을 돕는 기록 안내
}

export const PENALTY_ACTS: PenaltyAct[] = [
  {
    id: 'no-disinfect',
    title: '소독 미실시',
    detail: '법 제17조제2항에 따른 소독을 실시하지 않음',
    deduct: 5,
    basis: '별표 2 제2호파목',
    outbreakOnly: true,
    hint: { recordType: '소독', windowDays: 7, label: '최근 7일 소독 기록' },
  },
  {
    id: 'fmd-vaccine-order',
    title: '구제역 예방접종 명령 위반',
    detail: '법 제15조제1항에 따른 구제역 예방접종 명령을 지키지 않음',
    deduct: 'all',
    basis: '별표 2 제2호카목1) 단서',
    outbreakOnly: true,
    hint: { recordType: '접종', windowDays: 365, label: '최근 1년 접종 기록' },
  },
  {
    id: 'other-order',
    title: '그 밖의 검사·주사 명령 위반',
    detail: '검사·주사·약물목욕·면역요법·투약 명령을 지키지 않음(구제역 예방접종 제외)',
    deduct: 5,
    basis: '별표 2 제2호카목1) 본문',
    outbreakOnly: true,
  },
];

// 최저 보장: 가축에 대한 보상금이 가축평가액의 20%보다 적으면 20% (별표 2 제4호, 제1호~제3호보다 우선)
// 제4호에는 단서·제외 규정이 없어(2026-11-29 원문 확인) 전액 감액 사유(제2호카목1) 단서 등)에도 적용한다.
// 문언에 따른 계산이라 화면에 "실제 지급은 지자체 평가로 정해짐"을 함께 안내한다
export const MIN_COMPENSATION_PCT = 20;

// 제2호나목: 구제역·럼피스킨병·고병원성 조류인플루엔자·아프리카돼지열병·돼지열병·브루셀라병(소)·뉴캣슬병
// 감염가축이 발견된 농가는 가축평가액의 100분의 20
export const OUTBREAK_DEDUCT_PCT = 20;
export type OutbreakStatus = 'unknown' | 'outbreak' | 'none';

export interface CompensationCalc {
  deductTotal: number;       // 감액 합계 % (발생 농가 20% 포함, 전액 감액이면 100, 100을 넘지 않음)
  outbreakDeduct: number;    // 제2호나목으로 더한 % (발생 농가면 20, 아니면 0)
  excludedActIds: string[];  // 골랐지만 제2호 단서로 빠진 행위(발생 안 함일 때)
  fullDeduction: boolean;    // 전액 감액 사유를 골랐는지
  minApplied: boolean;       // 최저 보장 20%가 적용됐는지
  compensationRate: number;  // 보상 비율 % (20~100)
  estimatedAmount: number | null;
  maxAmount: number | null;  // 감액 없을 때(추정 평가액 전액)
}

// selected: 고른 행위 id. appraisal: 추정 가축평가액(원), 모르면 null. outbreak: 발생 여부(기본 unknown)
export function computeCompensation(
  selected: Iterable<string>, appraisal: number | null, outbreak: OutbreakStatus = 'unknown',
): CompensationCalc {
  const ids = new Set(selected);
  const chosen = PENALTY_ACTS.filter((a) => ids.has(a.id));
  const acts = outbreak === 'none' ? chosen.filter((a) => !a.outbreakOnly) : chosen;
  const excludedActIds = chosen.filter((a) => !acts.includes(a)).map((a) => a.id);
  const outbreakDeduct = outbreak === 'outbreak' ? OUTBREAK_DEDUCT_PCT : 0;
  const fullDeduction = acts.some((a) => a.deduct === 'all');
  const sum = outbreakDeduct + acts.reduce((n, a) => n + (a.deduct === 'all' ? 0 : a.deduct), 0);
  const deductTotal = fullDeduction ? 100 : Math.min(100, sum);
  const raw = 100 - deductTotal;
  const minApplied = raw < MIN_COMPENSATION_PCT;
  const compensationRate = Math.max(MIN_COMPENSATION_PCT, raw);
  const maxAmount = appraisal != null && appraisal > 0 ? Math.round(appraisal) : null;
  const estimatedAmount = maxAmount != null ? Math.round(maxAmount * compensationRate / 100) : null;
  return { deductTotal, outbreakDeduct, excludedActIds, fullDeduction, minApplied, compensationRate, estimatedAmount, maxAmount };
}

// ─── 추정 가축평가액 (축종별로 따로 계산해 합친다) ─────────────────
// 예전에는 프로필의 첫 축종 × 전체 두수로 계산해서 소 60두 + 돼지 200두가 "소 260두"(약 10.4억)가 됐다(QA, 2026-11-30)
export const ANIMAL_UNIT_PRICE: Record<string, number> = {
  '소':     4_000_000,
  '돼지':     500_000,
  '닭':         8_000,
  '오리':      15_000,
  '염소·양':  300_000,
  '기타':     100_000,
};

export interface AppraisalLine { kind: string; heads: number; unitPrice: number; amount: number }
export interface AppraisalEstimate {
  total: number | null;          // 모르면 null
  lines: AppraisalLine[];        // 축종별
  source: 'barns' | 'profile' | 'none';
  reason?: 'no-count' | 'mixed-without-barns';
}

// barns: 축사(축종·두수). 두수가 있는 축사가 있으면 그것으로, 없으면 프로필(축종이 하나일 때만)로 계산
export function estimateAppraisal(
  barns: { kind?: string | null; head_count?: number | null }[],
  profile: { farmTypes: string[]; livestockCount: number },
): AppraisalEstimate {
  const byKind = new Map<string, number>();
  for (const b of barns) {
    const heads = Number(b.head_count ?? 0);
    if (!b.kind || !(heads > 0)) continue;
    byKind.set(b.kind, (byKind.get(b.kind) ?? 0) + heads);
  }
  const line = (kind: string, heads: number): AppraisalLine => {
    const unitPrice = ANIMAL_UNIT_PRICE[kind] ?? ANIMAL_UNIT_PRICE['기타'];
    return { kind, heads, unitPrice, amount: unitPrice * heads };
  };
  if (byKind.size > 0) {
    const lines = [...byKind].map(([k, h]) => line(k, h));
    return { total: lines.reduce((n, l) => n + l.amount, 0), lines, source: 'barns' };
  }
  const types = profile.farmTypes.filter(Boolean);
  if (!(profile.livestockCount > 0) || types.length === 0) return { total: null, lines: [], source: 'none', reason: 'no-count' };
  // 축종이 여럿인데 축종별 두수를 모르면 나눌 수 없다 → 금액을 내지 않고 축사 입력을 안내
  if (types.length > 1) return { total: null, lines: [], source: 'none', reason: 'mixed-without-barns' };
  const l = line(types[0], profile.livestockCount);
  return { total: l.amount, lines: [l], source: 'profile' };
}

// ── 시행 예정 제도(2026-12-06) ─────────────────────────────────────
// 계산에는 넣지 않고 화면 아래 "참고용"으로만 보여 준다. 현행 기준은 위 값(2026.4.21 대통령령 제36267호)이다.
// - 법 개정: 2026.10.27 공포, 공포 후 6개월 뒤 시행(2027년 4월). 농림축산식품부 보도자료(2026.10.26)
// - 시행령 개정안: 2026년 7월 입법예고(데일리벳·양돈타임스 보도). 2026-12-06 기준 공포를 확인하지 못해 '입법예고 단계'로 둔다.
//   공포되면 status와 문구를 바꾸고, 시행일 이후에는 위 현행 값(MIN_COMPENSATION_PCT 등)을 고친다
export interface UpcomingChange {
  status: '시행 예정' | '입법예고 단계';
  when: string;
  lines: string[];
  source: string;
}

export const UPCOMING_CHANGES: UpcomingChange[] = [
  {
    status: '시행 예정',
    when: '2027년 4월부터',
    lines: [
      '감액 뒤 받을 수 있는 보상금 상한이 평가액의 80%에서 90%로 올라요',
      '시·군·구에서 처음 신고한 농가는 평가액의 100%까지 받을 수 있어요',
    ],
    source: '가축전염병 예방법 개정(2026.10.27 공포)',
  },
  {
    status: '입법예고 단계',
    when: '시행일 미정',
    lines: [
      '최저 보장이 평가액의 20%에서 30%로 오르는 안이에요. 구제역 백신 명령을 어긴 발생 농가는 빼요',
      '질병관리 우수 농가와 빠른 신고 농가의 경감이 커지는 안이에요',
      '검사·주사·투약 명령 위반 감액이 5%에서 20%로 커지는 안이에요',
    ],
    source: '가축전염병 예방법 시행령 개정안(2026년 7월 입법예고)',
  },
];
