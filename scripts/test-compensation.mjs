// src/lib/compensation-calc.ts 단위 테스트 (보상금 시뮬레이션, 시행령 [별표 2] 2026.4.21 기준)
//   node --no-warnings scripts/test-compensation.mjs
import { computeCompensation, estimateAppraisal, PENALTY_ACTS, MIN_COMPENSATION_PCT, OUTBREAK_DEDUCT_PCT } from '../src/lib/compensation-calc.ts';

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

// 발생 여부 (2026-11-30): outbreak → 제2호나목 20% 추가, none → 제2호 단서로 바목~버목(파목·카목) 제외
const ob = computeCompensation([], A, 'outbreak');
check('발생 농가 → -20% → 80%', OUTBREAK_DEDUCT_PCT === 20 && ob.compensationRate === 80 && ob.outbreakDeduct === 20, JSON.stringify(ob));
const obDis = computeCompensation(['no-disinfect'], A, 'outbreak');
check('발생 농가 + 소독 미실시 → 75%', obDis.compensationRate === 75 && obDis.deductTotal === 25, JSON.stringify(obDis));
const obFmd = computeCompensation(['fmd-vaccine-order'], A, 'outbreak');
check('발생 농가 + 구제역 예방접종 명령 위반 → 전액 감액, 최저 20%', obFmd.fullDeduction && obFmd.compensationRate === 20 && obFmd.minApplied, JSON.stringify(obFmd));
const no = computeCompensation(['no-disinfect', 'fmd-vaccine-order'], A, 'none');
check('발생 안 함 → 고른 파목·카목 감액 제외 → 100%', no.compensationRate === 100 && no.outbreakDeduct === 0 && !no.fullDeduction
  && JSON.stringify(no.excludedActIds) === JSON.stringify(['no-disinfect', 'fmd-vaccine-order']), JSON.stringify(no));
check('기본(unknown)은 예전과 같음', computeCompensation(['no-disinfect'], A).compensationRate === 95 && computeCompensation(['no-disinfect'], A, 'unknown').outbreakDeduct === 0);
check('모든 행위가 제2호 단서 대상(파목·카목)', PENALTY_ACTS.every((a) => a.outbreakOnly === true));

// 축종별 평가액: 소 60 + 돼지 200 → 60×400만 + 200×50만 = 3.4억 (예전: 소 260두 10.4억)
const mixed = estimateAppraisal([{ kind: '소', head_count: 60 }, { kind: '돼지', head_count: 200 }], { farmTypes: ['소', '돼지'], livestockCount: 260 });
check('축사 두수로 축종별 계산: 소 60 + 돼지 200 = 3.4억', mixed.total === 340_000_000 && mixed.source === 'barns' && mixed.lines.length === 2, JSON.stringify(mixed));
const sameKind = estimateAppraisal([{ kind: '돼지', head_count: 100 }, { kind: '돼지', head_count: 50 }, { kind: '소', head_count: 0 }], { farmTypes: ['돼지'], livestockCount: 0 });
check('같은 축종 축사는 합치고 두수 0 축사는 뺌', sameKind.total === 75_000_000 && sameKind.lines.length === 1, JSON.stringify(sameKind));
const prof = estimateAppraisal([], { farmTypes: ['소'], livestockCount: 10 });
check('축사가 없고 축종 하나면 프로필로', prof.total === 40_000_000 && prof.source === 'profile', JSON.stringify(prof));
const mixNoBarn = estimateAppraisal([], { farmTypes: ['소', '돼지'], livestockCount: 260 });
check('축사가 없고 축종이 여럿이면 금액을 내지 않음', mixNoBarn.total === null && mixNoBarn.reason === 'mixed-without-barns', JSON.stringify(mixNoBarn));
check('두수가 없으면 null', estimateAppraisal([], { farmTypes: ['소'], livestockCount: 0 }).total === null);

const pass = results.filter(Boolean).length;
console.log(`\n${pass}/${results.length} 통과`);
process.exit(pass === results.length ? 0 : 1);
