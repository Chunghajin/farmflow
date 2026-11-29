// _shared/checklist.ts 감액 % 테스트 (시행령 [별표 2] 2026.4.21 기준, 2026-11-29)
//   deno test supabase/functions/_shared/checklist_test.ts
import { byPenaltyPriority, CHECK_TASKS, KST_OFFSET_MIN, penaltyMinPct, savedManualCheckedIds, savedManualResults } from './checklist.ts';

const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };

Deno.test('감액 %는 별표 2에 직접 해당하는 항목에만, 근거와 함께', () => {
  const withPenalty = Object.fromEntries(CHECK_TASKS.filter((t) => t.penalty).map((t) => [t.id, t.penalty]));
  ok(JSON.stringify(withPenalty) === JSON.stringify({ h2: '-10~60%', d4: '-5%', v2: '-5%', p2: '-5%', p3: '-5%', w3: '-10%' }), JSON.stringify(withPenalty));
  for (const t of CHECK_TASKS.filter((t) => t.penalty)) ok(!!t.penaltyBasis?.startsWith('제2호'), `${t.id} 근거 없음`);
  // 예전에 %가 있던 항목은 % 대신 안내
  for (const id of ['h1', 'd1', 'd3', 'v1', 'r1', 'f4', 'p1']) {
    const t = CHECK_TASKS.find((x) => x.id === id)!;
    ok(!t.penalty && t.penaltyNote === '보상금 감액 기준에 직접 해당하는 항목 아님', `${id}: ${t.penalty} ${t.penaltyNote}`);
  }
});

Deno.test('penaltyMinPct: 범위는 가장 낮은 값, 없으면 0', () => {
  ok(penaltyMinPct({ penalty: '-10~60%' }) === 10, '범위');
  ok(penaltyMinPct({ penalty: '-5%' }) === 5, '단일');
  ok(penaltyMinPct({}) === 0, '없음');
});

Deno.test('byPenaltyPriority: % 큰 것 → % 없는 필수 → 그 밖', () => {
  const daily = CHECK_TASKS.filter((t) => t.freq === 'daily').sort(byPenaltyPriority).map((t) => t.id);
  ok(daily[0] === 'h2' && daily[1] === 'v2' && daily[2] === 'd4', daily.slice(0, 4).join(','));
  const firstNoPct = daily.findIndex((id) => !CHECK_TASKS.find((t) => t.id === id)!.penalty);
  ok(daily.slice(firstNoPct).every((id) => !CHECK_TASKS.find((t) => t.id === id)!.penalty), '% 없는 항목은 뒤');
});

// 직접 체크한 항목 복원 (QA B, 2026-11-30)
const saveRec = (iso: string, freq: string, completedIds: string[]) =>
  ({ type: '체크리스트', created_at: iso, form_data: { notes: JSON.stringify({ freq, completedIds }) } });
const NOW = new Date('2026-11-30T05:00:00Z');   // KST 11/30 14:00

Deno.test('savedManualCheckedIds: 오늘 저장한 일일 체크리스트에 f1이 있으면 복원', () => {
  const ids = savedManualCheckedIds([saveRec('2026-11-30T01:00:00Z', 'daily', ['h1', 'f1'])], NOW, KST_OFFSET_MIN);
  if (!ids.has('f1') || ids.size !== 1) throw new Error(JSON.stringify([...ids]));
});

Deno.test('savedManualCheckedIds: 같은 주기에서는 최신 저장만 본다(체크를 풀고 다시 저장)', () => {
  const ids = savedManualCheckedIds([
    saveRec('2026-11-30T01:00:00Z', 'daily', ['f1']),
    saveRec('2026-11-30T02:00:00Z', 'daily', ['h1']),
  ], NOW, KST_OFFSET_MIN);
  if (ids.has('f1')) throw new Error('최신 저장에 f1이 없는데 복원됨');
});

Deno.test('savedManualCheckedIds: 어제(KST) 저장, 다른 주기, 깨진 notes는 무시', () => {
  const ids = savedManualCheckedIds([
    saveRec('2026-11-29T14:59:00Z', 'daily', ['f1']),          // KST 11/29 23:59
    saveRec('2026-11-30T01:00:00Z', 'weekly', ['f1']),          // f1은 일일 항목
    { type: '체크리스트', created_at: '2026-11-30T01:30:00Z', form_data: { notes: '{깨짐' } },
    { type: '소독', created_at: '2026-11-30T01:30:00Z', form_data: { notes: JSON.stringify({ freq: 'daily', completedIds: ['f1'] }) } },
  ], NOW, KST_OFFSET_MIN);
  if (ids.size !== 0) throw new Error(JSON.stringify([...ids]));
});

// 정상/이상 결과 (2026-11-30)
const saveRes = (iso: string, completedIds: string[], results?: Record<string, string>) =>
  ({ type: '체크리스트', created_at: iso, form_data: { notes: JSON.stringify({ freq: 'daily', completedIds, ...(results ? { results } : {}) }) } });

Deno.test('savedManualResults: 결과가 있는 저장만 복원(정상·이상)', () => {
  const a = savedManualResults([saveRes('2026-11-30T01:00:00Z', ['f1'], { f1: 'abnormal' })], NOW, KST_OFFSET_MIN);
  if (a.get('f1') !== 'abnormal') throw new Error(JSON.stringify([...a]));
  const b = savedManualResults([saveRes('2026-11-30T01:00:00Z', ['f1'], { f1: 'normal' })], NOW, KST_OFFSET_MIN);
  if (b.get('f1') !== 'normal') throw new Error(JSON.stringify([...b]));
});

Deno.test('savedManualResults: 결과 없는 예전 저장·이상한 값·최신 저장에 없음은 미완료', () => {
  if (savedManualResults([saveRes('2026-11-30T01:00:00Z', ['f1'])], NOW, KST_OFFSET_MIN).size !== 0) throw new Error('결과 없는 저장이 복원됨');
  if (savedManualResults([saveRes('2026-11-30T01:00:00Z', ['f1'], { f1: 'yes' })], NOW, KST_OFFSET_MIN).size !== 0) throw new Error('이상한 값');
  const later = savedManualResults([
    saveRes('2026-11-30T01:00:00Z', ['f1'], { f1: 'normal' }),
    saveRes('2026-11-30T02:00:00Z', ['h1'], {}),
  ], NOW, KST_OFFSET_MIN);
  if (later.size !== 0) throw new Error('최신 저장에서 푼 체크가 복원됨');
});
