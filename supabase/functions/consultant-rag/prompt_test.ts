// consultant-rag/prompt.ts 단위 테스트 (v4: 체크리스트·기록을 넣을 질문 판별)
//   deno test supabase/functions/consultant-rag/prompt_test.ts
import { asksAboutCompensation, asksAboutFarm, buildConsultantPrompt, limitOtherIncomplete, PROMPT_LIMITS, CONSULTANT_PROMPT_VERSION } from './prompt.ts';

const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };
const questions = JSON.parse(await Deno.readTextFile(new URL('../../../scripts/eval-questions.json', import.meta.url)));
const list: { id: string; question: string }[] = Array.isArray(questions) ? questions : questions.questions;

Deno.test('v10 버전 문자열', () => ok(CONSULTANT_PROMPT_VERSION === 'v10-2026-11-30', CONSULTANT_PROMPT_VERSION));

Deno.test('asksAboutFarm: 평가 질문 q01~q10', () => {
  // 우리 농장 상태·기록·할 일: q01(오늘 못 한), q02(우리 농장 추가 조치), q03(이번 주 빠진 날), q08(우리 농장 사료비),
  // q10(소 농가가 매일 해야 할 방역 — expected가 체크리스트 연결을 가산점으로 둔 농장 맞춤 질문, v5)
  const farm = new Set(['q01', 'q02', 'q03', 'q08', 'q10']);
  for (const q of list) ok(asksAboutFarm(q.question) === farm.has(q.id), `${q.id} ${q.question} → ${asksAboutFarm(q.question)}`);
});

Deno.test('asksAboutFarm: 지침만 묻는 질문은 아님', () => {
  for (const q of ['농장 출입기록부에는 뭘 적어야 해?', '소독은 얼마나 자주 해야 하나요?', '방역수칙을 안 지키면 과태료가 나와?', '구제역 백신은 언제 맞혀야 하나요?'])
    ok(!asksAboutFarm(q), q);
  for (const q of ['축사 입구 소독조 소독액은 며칠마다 갈아야 해?', '출입기록부에 뭘 적어야 해?'])
    ok(!asksAboutFarm(q), `지침 질문: ${q}`);
  for (const q of ['매일 꼭 해야 할 방역은 뭐야?', '구제역 나면 뭘 해야 해?', '겨울에 해야 할 조치 알려줘', '오늘 뭐부터 해야 해?', '이번 주 소독 기록 빠진 날 있어?', '저희 농장 체크리스트 현황 알려줘', '아직 안 한 일 알려줘', '내 농장 방역 완료됐어?'])
    ok(asksAboutFarm(q), q);
});

Deno.test('v5: 체크리스트가 없으면 체크리스트·"그 밖에 미완료" 규칙도 넣지 않음', () => {
  const without = buildConsultantPrompt('농장 출입기록부에는 뭘 적어야 해?', { farm: '축종: 한우', vector: '출입기록부 항목' }, '11월 29일');
  ok(!without.includes('그 밖에 미완료') && !without.includes('미완료" 항목만'), '체크리스트 없음 → 규칙 없음');
  ok(!without.includes('유형별 기록이 빠진 날" 섹션에서'), '빠진 날 자료 없음 → 규칙 없음');
  const withList = buildConsultantPrompt('오늘 뭐부터 해야 해?', { farm: '축종: 한우', checklist: '미완료: 소독조 소독액 농도 확인', recordGaps: '차량 기록: 빠진 날 없음' }, '11월 29일');
  ok(withList.includes('"그 밖에 미완료:"는 체크리스트 현황의 미완료 항목에만'), '체크리스트 있음 → 규칙 있음');
  ok(withList.includes('유형별 기록이 빠진 날" 섹션에서'), '빠진 날 자료 있음 → 규칙 있음');
});

Deno.test('v6: "그 밖에 미완료:"는 감액 순으로 최대 3개', () => {
  const prio = ['소독조 소독액 농도 확인', '전실(前室) 소독 현황 점검', '가축 건강 일일 점검', '폐사 개체 기록 및 신고', 'CCTV 정상 작동 확인'];
  const a = '① 무엇 ② 무엇\n그 밖에 미완료: CCTV 정상 작동 확인, 폐사 개체 기록 및 신고, 전실 소독 현황 점검, 가축 건강 일일 점검, 소독조 소독액 농도 확인입니다.';
  const out = limitOtherIncomplete(a, prio);
  ok(out.endsWith('그 밖에 미완료: 소독조 소독액 농도 확인, 전실 소독 현황 점검, 가축 건강 일일 점검.'), out);
  ok(out.startsWith('① 무엇 ② 무엇\n'), '앞부분 그대로');
  // 3개 이하·목록 없음은 그대로(순서만 감액 순)
  ok(limitOtherIncomplete('그 밖에 미완료: CCTV 정상 작동 확인', prio) === '그 밖에 미완료: CCTV 정상 작동 확인', '1개');
  ok(limitOtherIncomplete('그 밖에 필요한 것: 소독', prio) === '그 밖에 필요한 것: 소독', '"미완료" 아닌 줄은 그대로');
  // 체크리스트에 없는 이름은 뒤로
  ok(limitOtherIncomplete('그 밖에 미완료: 모르는 항목, CCTV 정상 작동 확인', prio, 1) === '그 밖에 미완료: CCTV 정상 작동 확인', '없는 이름은 뒤로');
});

Deno.test('v6: 프롬프트 상한이 gemma 16K TPM 안에 듦', () => {
  const est = Math.ceil(PROMPT_LIMITS.promptChars / 1.3) + 500 + 1024;
  ok(est < 16000, `상한 ${PROMPT_LIMITS.promptChars}자 → 약 ${est}토큰`);
  const huge = buildConsultantPrompt('오늘 뭐부터 해야 해?', { farm: 'x', checklist: 'y', records: '기록 '.repeat(5000), vector: '지침 '.repeat(5000) }, '11월 29일');
  ok(huge.length <= PROMPT_LIMITS.promptChars, `긴 context도 상한 안으로 줄임: ${huge.length}자`);
});

// v10: 보상금 질문 판별과 규칙 (숫자를 박지 않는다)
Deno.test('asksAboutCompensation: 보상금·감액 질문만', () => {
  for (const q of ['닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요?', '방역수칙을 안 지키면 살처분 보상금이 얼마나 깎여?', '감액 기준 알려줘',
    '살처분하면 얼마나 받아?', '돼지가 죽었는데 신고를 늦게 하면 어떻게 돼?', '폐사 신고를 3일 늦게 하면 손해가 있어?',
    '의심축 신고 지연하면 불이익 있어?', '신고 안 하면 보상 못 받아?', '보상을 덜 받는 경우가 뭐야?', '늦게 신고하면 어떻게 돼?', '미신고 농가는 어떻게 돼?'])
    ok(asksAboutCompensation(q), q);
  for (const q of ['출입기록부에 뭘 적어야 해?', '소독조 소독액은 며칠마다 갈아야 해?', '오늘 아직 못 한 방역 항목 중에 뭘 먼저 해야 해?',
    '소독은 얼마나 자주 해야 하나요?', '돼지 몇 마리가 열이 나고 사료를 잘 안 먹어. 무슨 병이야?', '의심 증상이 있으면 어디에 신고해?',
    '이번 주에 출입 차량 소독 기록이 빠진 날 있어?', '가축전염병예방법 제99조의7에 따른 방역 장려금은 어떻게 신청해?'])
    ok(!asksAboutCompensation(q), q);
});

Deno.test('보상금 규칙은 보상금 질문에만, 숫자 없이', () => {
  const comp = buildConsultantPrompt('닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요?', { vector: '[1] 자료' }, '11월 30일');
  ok(comp.includes('발생 농가') && comp.includes('신고해야 하는 날(기준일)'), '보상금 규칙 없음');
  const rule = comp.split('\n').filter(l => l.includes('발생 농가') || l.includes('기준일') || l.includes('가축평가액에 따라')).join('\n');
  ok(!/\d+\s*%/.test(rule), `규칙에 비율 숫자: ${rule}`);
  const other = buildConsultantPrompt('출입기록부에 뭘 적어야 해?', { vector: '[1] 자료' }, '11월 30일');
  ok(!other.includes('발생 농가'), '보상금이 아닌 질문에 보상금 규칙');
});

Deno.test('asksAboutCompensation: 평가 질문 q01~q10 중 켜지는 것은 q05뿐(v10 확장 전후 같음)', () => {
  const on = list.filter(q => asksAboutCompensation(q.question)).map(q => q.id);
  ok(JSON.stringify(on) === JSON.stringify(['q05']), JSON.stringify(on));
});
