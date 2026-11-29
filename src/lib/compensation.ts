import { supabase } from './supabase';

// ─── 감액 규칙 (가축전염병 예방법 시행령 [별표 2] 2026.4.21 개정, 2026-11-29 정리) ─────
// 앱 기록으로 판단할 수 있고 별표 2의 감액 사유에 직접 해당하는 것만 둔다.
//   예전 규칙(2015 기준 추정): 소독 20%, 차량 출입 10%, 예찰 10%, 접종 10%
//   차량 출입 기록·예찰 기록은 별표 2의 감액 사유가 아니라서 뺐다(출입기록 미보관은 과태료, 별표 3).
// 양성농장 기본 20% 등 기록으로 알 수 없는 감액과 경감(질병관리등급 등)은 넣지 않는다 → 화면에 참고용 안내
export interface PenaltyRule {
  id: string;
  title: string;
  detail: string;
  recordType: string;   // records.type 값
  windowDays: number;   // 최근 몇 일 이내 기록이 있어야 OK
  deductPct: number;    // 없을 때 감액 % (가축평가액 기준)
  basis: string;        // 별표 2 근거
}

export const PENALTY_RULES: PenaltyRule[] = [
  {
    id: 'disinfect',
    title: '소독 기록',
    detail: '최근 7일 내 소독 실시 기록',
    recordType: '소독',
    windowDays: 7,
    deductPct: 5,
    basis: '별표 2 제2호파목 소독 미실시 5%',
  },
  {
    id: 'vaccination',
    title: '정기 접종 기록',
    detail: '최근 1년 내 접종 기록 (구제역 예방접종 명령 위반은 전액 감액)',
    recordType: '접종',
    windowDays: 365,
    deductPct: 5,
    basis: '별표 2 제2호카목1) 검사·주사 등 명령 위반 5%',
  },
];

// 최저 보장: 보상금이 가축평가액의 20%보다 적으면 20% (별표 2 제4호)
export const MIN_COMPENSATION_PCT = 20;

// ─── 가축별 표준 시장가 (원/두·마리) ─────────────────────────
const ANIMAL_UNIT_PRICE: Record<string, number> = {
  '소':     4_000_000,
  '돼지':     500_000,
  '닭':         8_000,
  '오리':      15_000,
  '염소·양':  300_000,
  '기타':     100_000,
};

// 살처분 가축 보상의 기준: 가축평가액의 전액 (별표 2 제1호마목). 예전에는 시장가의 80%로 계산했다.
// 평가액은 실제로는 살처분 날 기준으로 평가하므로, 여기서는 표준 시장가로 추정한다
const BASE_RATE = 1.0;

// ─── 타입 ───────────────────────────────────────────────────
export interface RuleResult {
  rule: PenaltyRule;
  hasRecord: boolean;   // 기록 있으면 true
  recordCount: number;
}

export interface CompensationResult {
  compensationRate: number;        // 20–100 (최저 보장 20%)
  deductTotal: number;             // 감액 합계 %
  rules: RuleResult[];
  estimatedAmount: number | null;  // 예상 수령액 (원), 프로필 없으면 null
  maxAmount: number | null;        // 감액 없을 때 수령액(추정 평가액 전액)
  livestockCount: number;
  farmTypes: string[];
}

// ─── 메인 조회 함수 ──────────────────────────────────────────
export async function fetchCompensationData(userId: string): Promise<CompensationResult> {
  const now = new Date();

  // 1) 가장 긴 window(365일) 기간의 records 한 번에 조회
  const since = new Date(now);
  since.setDate(since.getDate() - 365);

  const [recordsRes, profileRes] = await Promise.all([
    supabase
      .from('records')
      .select('type, created_at')
      .eq('user_id', userId)
      .gte('created_at', since.toISOString()),
    supabase
      .from('profiles')
      .select('livestock_count, farm_types')
      .eq('id', userId)
      .single(),
  ]);

  const records = recordsRes.data ?? [];
  const livestock_count: number = profileRes.data?.livestock_count ?? 0;
  const farm_types: string[]   = profileRes.data?.farm_types ?? [];

  // 2) 규칙별 체크
  const rules: RuleResult[] = PENALTY_RULES.map(rule => {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - rule.windowDays);
    const matching = records.filter(
      r => r.type === rule.recordType && new Date(r.created_at) >= cutoff
    );
    return { rule, hasRecord: matching.length > 0, recordCount: matching.length };
  });

  // 3) 감액 합산
  const deductTotal = rules.reduce(
    (acc, r) => acc + (r.hasRecord ? 0 : r.rule.deductPct),
    0
  );
  const compensationRate = Math.max(MIN_COMPENSATION_PCT, 100 - deductTotal);

  // 4) 예상 금액 (사육두수·축종 있을 때만)
  let estimatedAmount: number | null = null;
  let maxAmount: number | null = null;

  if (livestock_count > 0 && farm_types.length > 0) {
    const unitPrice = ANIMAL_UNIT_PRICE[farm_types[0]] ?? ANIMAL_UNIT_PRICE['기타'];
    const marketTotal = unitPrice * livestock_count;
    maxAmount       = Math.round(marketTotal * BASE_RATE);
    estimatedAmount = Math.round(maxAmount * compensationRate / 100);
  }

  return { compensationRate, deductTotal, rules, estimatedAmount, maxAmount, livestockCount: livestock_count, farmTypes: farm_types };
}

// ─── 금액 포맷 헬퍼 ──────────────────────────────────────────
export function formatKRW(won: number): string {
  if (won >= 100_000_000) {
    const eok = won / 100_000_000;
    return `약 ${eok % 1 === 0 ? eok.toFixed(0) : eok.toFixed(1)}억원`;
  }
  if (won >= 10_000) {
    const man = Math.round(won / 10_000);
    return `약 ${man.toLocaleString()}만원`;
  }
  return `${won.toLocaleString()}원`;
}
