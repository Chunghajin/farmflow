import { supabase } from './supabase';

// 감액 사유·계산은 compensation-calc.ts(순수 함수, 시행령 [별표 2] 2026.4.21 개정 기준).
// 여기서는 농장 정보와 "판단을 돕는 기록 안내"만 불러온다. 감액 여부는 사용자가 행위로 고른다
// (예전에는 소독·차량·예찰·접종 "기록 없음"을 감액으로 계산했다. 2026-11-29 체크리스트와 같은 원칙으로 바꿈).
import { PENALTY_ACTS, estimateAppraisal, type AppraisalEstimate } from './compensation-calc';
export {
  PENALTY_ACTS, MIN_COMPENSATION_PCT, OUTBREAK_DEDUCT_PCT, computeCompensation, estimateAppraisal,
  type PenaltyAct, type CompensationCalc, type OutbreakStatus, type AppraisalEstimate,
} from './compensation-calc';

// 가축별 표준 시장가와 축종별 평가액 계산은 compensation-calc.ts(ANIMAL_UNIT_PRICE, estimateAppraisal)

// 살처분 가축 보상의 기준: 가축평가액의 전액 (별표 2 제1호마목). 예전에는 시장가의 80%로 계산했다.
// 평가액은 실제로는 살처분한 날을 기준으로 평가하므로, 여기서는 표준 시장가로 추정한다

// ─── 타입 ───────────────────────────────────────────────────
export interface RecordHint {
  actId: string;
  label: string;        // 예: '최근 7일 소독 기록'
  hasRecord: boolean;
  recordCount: number;
}

export interface CompensationData {
  appraisal: number | null;        // 추정 가축평가액(원), 축종별 두수를 모르면 null
  estimate: AppraisalEstimate;     // 축종별 내역과 계산 근거(축사/프로필)
  hints: RecordHint[];
  livestockCount: number;
  farmTypes: string[];
}

// ─── 메인 조회 함수 ──────────────────────────────────────────
export async function fetchCompensationData(userId: string): Promise<CompensationData> {
  const now = new Date();
  const since = new Date(now);
  since.setDate(since.getDate() - 365);   // 안내에 쓰는 가장 긴 기간

  const [recordsRes, profileRes, barnsRes] = await Promise.all([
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
    supabase
      .from('barns')
      .select('kind, head_count')
      .eq('user_id', userId),
  ]);
  if (recordsRes.error) throw recordsRes.error;

  const records = recordsRes.data ?? [];
  const livestock_count: number = profileRes.data?.livestock_count ?? 0;
  const farm_types: string[]   = profileRes.data?.farm_types ?? [];

  const hints: RecordHint[] = PENALTY_ACTS.filter(a => a.hint).map(a => {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - a.hint!.windowDays);
    const matching = records.filter(r => r.type === a.hint!.recordType && new Date(r.created_at) >= cutoff);
    return { actId: a.id, label: a.hint!.label, hasRecord: matching.length > 0, recordCount: matching.length };
  });

  // 축종별로 따로 계산해 합친다(축사 두수 우선). 축사 조회가 실패하면 프로필로
  const estimate = estimateAppraisal(barnsRes.error ? [] : (barnsRes.data ?? []), { farmTypes: farm_types, livestockCount: livestock_count });
  return { appraisal: estimate.total, estimate, hints, livestockCount: livestock_count, farmTypes: farm_types };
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
