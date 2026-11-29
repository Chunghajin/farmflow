// 보상금 시뮬레이션 계산 (순수 함수, 외부 import 없음 — scripts/test-compensation.mjs가 Node로 테스트)
// 가축전염병 예방법 시행령 [별표 2] 보상금의 지급 및 감액 기준(2026.4.21 개정). 원문 문장은 DEVLOG 2026-11-29 참고.
//
// 체크리스트(_shared/checklist.ts)와 같은 원칙: 감액 사유는 "기록이 없음"이 아니라 별표 2에 적힌 행위로 고른다.
// 앱 기록은 판단을 돕는 안내로만 쓴다(기록이 없으면 실제 평가에서 미실시로 판단될 수 있음).
// 양성농장 기본 감액(제2호나목 20%) 등 앱이 알 수 없는 감액과 경감(제3호)은 넣지 않는다 → 참고용 추정
// 제2호 단서: 병성감정 결과 감염가축이 발견되지 않으면 바목~버목 감액(여기의 파목·카목 포함)은 적용하지 않는다
// → 화면에 안내(예방적 살처분 등)

export type Deduct = number | 'all';   // 'all' = 가축평가액의 전액 감액

export interface PenaltyAct {
  id: string;
  title: string;
  detail: string;
  deduct: Deduct;
  basis: string;           // 별표 2 근거(호·목)
  hint?: { recordType: string; windowDays: number; label: string };   // 판단을 돕는 기록 안내
}

export const PENALTY_ACTS: PenaltyAct[] = [
  {
    id: 'no-disinfect',
    title: '소독 미실시',
    detail: '법 제17조제2항에 따른 소독을 실시하지 않음',
    deduct: 5,
    basis: '별표 2 제2호파목',
    hint: { recordType: '소독', windowDays: 7, label: '최근 7일 소독 기록' },
  },
  {
    id: 'fmd-vaccine-order',
    title: '구제역 예방접종 명령 위반',
    detail: '법 제15조제1항에 따른 구제역 예방접종 명령을 지키지 않음',
    deduct: 'all',
    basis: '별표 2 제2호카목1) 단서',
    hint: { recordType: '접종', windowDays: 365, label: '최근 1년 접종 기록' },
  },
  {
    id: 'other-order',
    title: '그 밖의 검사·주사 명령 위반',
    detail: '검사·주사·약물목욕·면역요법·투약 명령을 지키지 않음(구제역 예방접종 제외)',
    deduct: 5,
    basis: '별표 2 제2호카목1) 본문',
  },
];

// 최저 보장: 가축에 대한 보상금이 가축평가액의 20%보다 적으면 20% (별표 2 제4호, 제1호~제3호보다 우선)
// 제4호에는 단서·제외 규정이 없어(2026-11-29 원문 확인) 전액 감액 사유(제2호카목1) 단서 등)에도 적용한다.
// 문언에 따른 계산이라 화면에 "실제 지급은 지자체 평가로 정해짐"을 함께 안내한다
export const MIN_COMPENSATION_PCT = 20;

export interface CompensationCalc {
  deductTotal: number;       // 고른 행위의 감액 합계 % (전액 감액이면 100, 100을 넘지 않음)
  fullDeduction: boolean;    // 전액 감액 사유를 골랐는지
  minApplied: boolean;       // 최저 보장 20%가 적용됐는지
  compensationRate: number;  // 보상 비율 % (20~100)
  estimatedAmount: number | null;
  maxAmount: number | null;  // 감액 없을 때(추정 평가액 전액)
}

// selected: 고른 행위 id. appraisal: 추정 가축평가액(원), 모르면 null
export function computeCompensation(selected: Iterable<string>, appraisal: number | null): CompensationCalc {
  const ids = new Set(selected);
  const acts = PENALTY_ACTS.filter((a) => ids.has(a.id));
  const fullDeduction = acts.some((a) => a.deduct === 'all');
  const sum = acts.reduce((n, a) => n + (a.deduct === 'all' ? 0 : a.deduct), 0);
  const deductTotal = fullDeduction ? 100 : Math.min(100, sum);
  const raw = 100 - deductTotal;
  const minApplied = raw < MIN_COMPENSATION_PCT;
  const compensationRate = Math.max(MIN_COMPENSATION_PCT, raw);
  const maxAmount = appraisal != null && appraisal > 0 ? Math.round(appraisal) : null;
  const estimatedAmount = maxAmount != null ? Math.round(maxAmount * compensationRate / 100) : null;
  return { deductTotal, fullDeduction, minApplied, compensationRate, estimatedAmount, maxAmount };
}
