// consultant-rag/prompt.ts 단위 테스트 (v4: 체크리스트·기록을 넣을 질문 판별)
//   deno test supabase/functions/consultant-rag/prompt_test.ts
import { asksAboutFarm, buildConsultantPrompt, buildRecordGaps, limitOtherIncomplete, PROMPT_LIMITS, CONSULTANT_PROMPT_VERSION } from './prompt.ts';
import { summarizeKahisOutbreaks, type KahisRow } from './kahis.ts';

const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };
const questions = JSON.parse(await Deno.readTextFile(new URL('../../../scripts/eval-questions.json', import.meta.url)));
const list: { id: string; question: string }[] = Array.isArray(questions) ? questions : questions.questions;

Deno.test('v7 버전 문자열', () => ok(CONSULTANT_PROMPT_VERSION === 'v7-2026-11-29', CONSULTANT_PROMPT_VERSION));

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

Deno.test('v7: q02 전국 발생은 사육 축종으로 거른 뒤 최근 5건을 고름', () => {
  const row = (LKNTS_NM: string, LVSTCKSPC_NM?: string): KahisRow =>
    ({ OCCRRNC_DE: '20261129', LKNTS_NM, LVSTCKSPC_NM, FARM_LOCPLC: '이천시' });
  const bees = row('낭충봉아부패병', '꿀벌');
  const rows = [
    row('아프리카돼지열병', '돼지'), row('결핵병', '소-젖소'), row('양 질병', '양'),
    ...Array(5).fill(bees), row('축종 미상 질병'),
  ];
  const result = summarizeKahisOutbreaks(rows, '이천시', new Set(['소', '돼지']));
  ok(!!result.national?.includes('아프리카돼지열병') && result.national.includes('결핵병'), '돼지와 소 품종을 포함');
  ok(!/낭충봉아부패병|양 질병|축종 미상/.test(result.national ?? ''), '나머지 축종은 전국 자료에서 제외');
  ok(!!result.local?.includes('낭충봉아부패병'), '지역 자료는 지역 기준');
  ok(!!summarizeKahisOutbreaks(rows, '', new Set(['염소·양'])).national?.includes('양 질병'), '복합 축종');
  ok(!summarizeKahisOutbreaks(rows, '', null).national, '축종 없으면 전국 자료 생략');
  ok(!summarizeKahisOutbreaks(rows, '', new Set(['기타'])).national, '기타는 특정 축종을 뜻하지 않음');
  ok(summarizeKahisOutbreaks([bees], '', new Set(['돼지'])).national ===
    '조회한 최근 전국 발생 1건 중 우리 농장 축종과 일치하는 기록 없음', '일치하는 발생이 없어도 전국 발생 0건이라고 하지 않음');
});

Deno.test('v7: q03 조회 범위와 누락일을 모델에 주고 범위 밖 안내 조건을 제한', () => {
  const q03 = list.find(q => q.id === 'q03')!.question;
  const days = [23, 24, 25, 26, 27, 28, 29].map(day => ({
    label: `11월 ${day}일`,
    start: Date.UTC(2026, 10, day - 1, 15),
    end: Date.UTC(2026, 10, day, 15),
  }));
  const recordGaps = buildRecordGaps(days, days.filter(d => !/25일|29일/.test(d.label)).map(d => ({
    type: d.label === '11월 24일' ? '차량없음' : '차량',
    created_at: new Date(d.start).toISOString(),
  })), [{ type: '차량', fills: [], daily: true }]);
  ok(recordGaps.includes('조회 범위(KST): 11월 23일부터 11월 29일까지(양 끝 날짜 포함)'), 'KST 범위');
  ok(recordGaps.includes('빠진 날 11월 25일, 11월 29일'), '지난 누락일과 오늘 누락일 모두 계산');
  ok(recordGaps.includes("11월 24일은 '차량 출입 없음'으로 기록해 빠진 날이 아님"), '차량 출입 없음은 누락 아님');

  const prompt = buildConsultantPrompt(q03, { recordGaps }, '11월 29일');
  ok(prompt.includes(recordGaps), '모델 입력에 누락일 자료 포함');
  ok(prompt.includes('지난 날짜도 그대로 답하고, 그 결과에 확인 불가나 문의 안내를 붙이지 않는다'), '조회된 날짜 보호');
  ok(prompt.includes('조회 시작일보다 이르거나 종료일보다 늦은 날짜까지 요청한 경우에만'), '질문한 범위 밖 날짜에만 제한 안내');
  const unavailable = buildConsultantPrompt(q03, { records: '조회 실패' }, '11월 29일');
  ok(!unavailable.includes('조회 범위(KST) 안의 누락일'), '조회 실패 시 조회 성공 전용 규칙 없음');
  ok(unavailable.includes('해당 기관에서 확인할 수 있는 방역 지침·발생 정보를 물었을 때만 안내'), '농장 기록 조회 실패를 방역기관에 이관하지 않음');
});
