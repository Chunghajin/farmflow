// _shared/checklist.ts 감액 % 테스트 (시행령 [별표 2] 2026.4.21 기준, 2026-11-29)
//   deno test supabase/functions/_shared/checklist_test.ts
import { byPenaltyPriority, CHECK_TASKS, penaltyMinPct } from './checklist.ts';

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
