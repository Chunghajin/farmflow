// 체크리스트 화면과 홈 상태 카드가 함께 쓰는 "오늘 남은 방역" 계산(2026-11-30 UI 개편).
// 완료 판정은 checklist 화면과 같다: 기록으로 자동 체크(computeAutoCheckedIds) + 정상/이상을 골라 저장한 직접 체크(savedManualResults).
// 보이는 항목도 같은 조건(isTaskVisible: 외국인 근로자 여부, 오늘 차량 없음, 축종)으로 거른다. 읽기만 하고 저장하지 않는다.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchBarns } from './db';
import { supabase } from './supabase';
import {
  CHECK_TASKS, computeAutoCheckedIds, isTaskVisible, resolveFarmKinds, savedManualResults,
  type ChecklistRecord,
} from '../../supabase/functions/_shared/checklist';

export const HAS_WORKERS_KEY  = 'farm_has_foreign_workers';
export const VEHICLE_NONE_KEY = 'vehicle_none_date';

// 축사(barns.kind)의 축종을 우선 사용하고, 축사가 없으면 농장 설정(profiles.farm_types)을 쓴다.
// 둘 다 없으면 null → 전체 항목 표시
export async function loadFarmKinds(userId: string): Promise<Set<string> | null> {
  const barns = await fetchBarns(userId);
  if (barns.some(b => !!b.kind)) return resolveFarmKinds(barns.map(b => b.kind), null);
  const { data } = await supabase.from('profiles').select('farm_types').eq('id', userId).single();
  return resolveFarmKinds([], data?.farm_types);
}

export type DailyStatus = { total: number; remaining: number };

/** 오늘(일간) 체크리스트 항목 수와 남은 수. records는 fetchRecords 결과를 그대로 넘긴다 */
export async function loadDailyStatus(userId: string, records: ChecklistRecord[]): Promise<DailyStatus> {
  const [workersRaw, vehicleRaw, farmKinds] = await Promise.all([
    AsyncStorage.getItem(HAS_WORKERS_KEY),
    AsyncStorage.getItem(VEHICLE_NONE_KEY),
    loadFarmKinds(userId).catch(() => null),
  ]);
  const hasWorkers = workersRaw === null ? null : workersRaw === 'true';
  const vehicleNone = vehicleRaw === new Date().toDateString();
  const now = new Date();
  const offset = -now.getTimezoneOffset();
  const auto = computeAutoCheckedIds(records, now, offset);
  const manual = savedManualResults(records, now, offset);
  const daily = CHECK_TASKS.filter(t => t.freq === 'daily' && isTaskVisible(t, { hasWorkers, vehicleNone, farmKinds }));
  const done = daily.filter(t => auto.has(t.id) || manual.has(t.id)).length;
  return { total: daily.length, remaining: daily.length - done };
}
