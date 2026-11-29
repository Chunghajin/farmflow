// src/lib/compensation-calc.ts 단위 테스트 (보상금 시뮬레이션, 시행령 [별표 2] 2026.4.21 기준)
//   node --no-warnings scripts/test-compensation.mjs
import { computeCompensation, PENALTY_ACTS, MIN_COMPENSATION_PCT } from '../src/lib/compensation-calc.ts';

const results = [];
const check = (name, cond, detail = '') => { results.push(cond); console.log(`${cond ? '✅' : '❌'} ${name}${!cond && detail ? ` — ${detail}` : ''}`); };
const A = 100_000_000;   // 추정 평가액 1억 원

const none = computeCompensation([], A);
check('아무것도 안 고르면 평가액 전액(100%)', none.compensationRate === 100 && none.estimatedAmount === A, JSON.stringify(none));
const dis = computeCompensation(['no-disinfect'], A);
check('소독 미실시 -5% → 95%', dis.compensationRate === 95 && dis.estimatedAmount === 95_000_000, JSON.stringify(dis));
const two = computeCompensation(['no-disinfect', 'other-order'], A);
check('소독 미실시 + 그 밖의 검사·주사 명령 위반 → 90%', two.compensationRate === 90 && two.deductTotal === 10, JSON.stringify(two));
const fmd = computeCompensation(['fmd-vaccine-order'], A);
check('구제역 예방접종 명령 위반 → 전액 감액이지만 제4호 최저 20% 보장',
  fmd.fullDeduction && fmd.deductTotal === 100 && fmd.minApplied && fmd.compensationRate === MIN_COMPENSATION_PCT && fmd.estimatedAmount === 20_000_000, JSON.stringify(fmd));
const noFarm = computeCompensation(['no-disinfect'], null);
check('평가액을 모르면 비율만', noFarm.compensationRate === 95 && noFarm.estimatedAmount === null && noFarm.maxAmount === null, JSON.stringify(noFarm));
check('모르는 id는 무시', computeCompensation(['x'], A).compensationRate === 100);
check('행위는 3개: 소독 미실시 5, 구제역 예방접종 명령 위반 전액, 그 밖의 검사·주사 명령 위반 5',
  JSON.stringify(PENALTY_ACTS.map((a) => [a.id, a.deduct])) === JSON.stringify([['no-disinfect', 5], ['fmd-vaccine-order', 'all'], ['other-order', 5]]));
check('모든 행위에 별표 2 근거', PENALTY_ACTS.every((a) => a.basis.startsWith('별표 2 제2호')));

const pass = results.filter(Boolean).length;
console.log(`\n${pass}/${results.length} 통과`);
process.exit(pass === results.length ? 0 : 1);
