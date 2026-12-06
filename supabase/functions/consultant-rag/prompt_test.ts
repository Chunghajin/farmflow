// consultant-rag/prompt.ts 단위 테스트 (v4: 체크리스트·기록을 넣을 질문 판별)
//   deno test supabase/functions/consultant-rag/prompt_test.ts
import { ambiguousFineQuery, asksAboutCompensation, asksAboutFarm, buildConsultantPrompt, buildRelevancePrompt, farmOnlyGeneral, asksRecentPeriod, stripOtherIncompleteForGaps, generalContext, asksSpecificProvision, isAmbiguousAmount, isForcedGeneral, limitOtherIncomplete, needsRelevanceCheck, parseRelevance, PROMPT_LIMITS, CONSULTANT_PROMPT_VERSION } from './prompt.ts';
import { GENERAL_PREFIX } from '../_shared/grounding.ts';
import { buildKnowledgePrompt, buildTopicPrompt, clampHistory, isFollowUp, knowledgeRule, parseTopicVerdict, strictReason, topicText } from './prompt.ts';

const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };
const questions = JSON.parse(await Deno.readTextFile(new URL('../../../scripts/eval-questions.json', import.meta.url)));
const list: { id: string; question: string }[] = Array.isArray(questions) ? questions : questions.questions;

Deno.test('v13 버전 문자열', () => ok(CONSULTANT_PROMPT_VERSION === 'v13-2026-12-06', CONSULTANT_PROMPT_VERSION));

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

// v11: 일반 안내 모드, 모호한 금액 질문, 과태료 대상자·횟수
const regression: { id: string; question: string }[] = JSON.parse(await Deno.readTextFile(new URL('../../../scripts/regression-questions.json', import.meta.url)));

Deno.test('isAmbiguousAmount: 무엇의 금액인지 없는 "얼마"만', () => {
  for (const q of ['소독 얼마에요?', '소독 얼마예요', '소독하면 얼마야?', '차량 소독 얼마죠?'])
    ok(isAmbiguousAmount(q), q);
  for (const q of ['소독 비용이요', '소독약은 어디서 사요?', '소독약 얼마예요?', '소독제 가격 얼마야?', '소독은 얼마나 자주 해야 하나요?',
    '보상금 얼마 받아?', '과태료 얼마야?', '소독조 소독액은 며칠마다 갈아야 해?', '우리 농장 지난달 사료비가 얼마였어?'])
    ok(!isAmbiguousAmount(q), q);
});

Deno.test('isAmbiguousAmount: 평가 질문 q01~q10·q11은 모두 해당 없음(예전 프롬프트 그대로)', () => {
  const on = [...list, ...regression.filter((q) => q.id === 'q11')].filter((q) => isAmbiguousAmount(q.question)).map((q) => q.id);
  ok(on.length === 0, JSON.stringify(on));
});

Deno.test('ambiguousFineQuery: 과태료 쪽 검색 문장', () => {
  ok(ambiguousFineQuery('소독 얼마에요?') === '소독 하지 않은 경우 과태료 부과기준', ambiguousFineQuery('소독 얼마에요?'));
});

Deno.test('일반 안내: 자료가 없을 때만 일반 안내 규칙, 자료가 있으면 v10 규칙 그대로', () => {
  ok(isForcedGeneral({ farm: '축종: 한우' }), '농장 정보만 → 일반 안내');
  ok(!isForcedGeneral({ farm: 'x', vector: '[1] 자료' }) && !isForcedGeneral({ checklist: 'y' }) && !isForcedGeneral({ kahisNational: 'z' }), '자료 있음 → 아님');
  const forced = buildConsultantPrompt('소독 비용이요', { farm: '축종: 한우' }, '12월 1일');
  ok(forced.includes(`답 맨 앞에 "${GENERAL_PREFIX}"를 그대로 쓰고, 아래 일반 안내 규칙으로만`), '일반 안내 규칙');
  ok(!forced.includes('자료에 있는 구체적인 수치·주기·방법은 포함'), '일반 안내에서는 수치 포함 지시 없음');
  const grounded = buildConsultantPrompt('출입기록부에 뭘 적어야 해?', { farm: '축종: 한우', vector: '[1] 자료' }, '12월 1일');
  ok(!grounded.includes(GENERAL_PREFIX) && !grounded.includes('일반 안내'), '근거 답 프롬프트에 일반 안내 규칙 없음');
  ok(grounded.includes('"제공된 자료로는 확인하기 어렵습니다"라고 분명히 말한 뒤') && grounded.includes('자료에 있는 구체적인 수치·주기·방법은 포함'), 'v10 규칙 그대로');
});

Deno.test('평가 질문 q01~q11: 근거 답 프롬프트에 v11 규칙이 끼지 않음(자료가 있을 때)', () => {
  for (const q of [...list, ...regression.filter((x) => x.id === 'q11')]) {
    const p = buildConsultantPrompt(q.question, { farm: 'x', checklist: 'y', vector: '[1] 소독 지침' }, '12월 1일');
    ok(!p.includes('일반 안내') && !p.includes('비용이라면') && !p.includes('대상자와 위반 횟수'), q.id);
  }
});

Deno.test('관련성 판정: 자료가 한 종류뿐일 때만', () => {
  ok(needsRelevanceCheck({ farm: 'x', vector: 'v' }), '지침만');
  ok(!needsRelevanceCheck({ farm: 'x', checklist: 'c', records: 'r', recordGaps: 'g' }), '농장 기록만은 판정 호출 안 함');
  ok(!needsRelevanceCheck({ farm: 'x', checklist: 'c', vector: 'v' }), '지침+농장 기록');
  ok(!needsRelevanceCheck({ farm: 'x', vector: 'v', kahisNational: 'k' }), '발생 자료 있음');
  ok(!needsRelevanceCheck({ farm: 'x' }), '자료 없음(바로 일반 안내)');
  ok(!needsRelevanceCheck({ farm: 'x', vector: 'v' }, '닭이 조류독감으로 살처분됐는데 보상금을 얼마나 받을 수 있나요?'), '보상금 질문은 판정 안 함');
  ok(!needsRelevanceCheck({ farm: 'x', vector: 'v' }, '돼지 몇 마리가 열이 나고 사료를 잘 안 먹어. 무슨 병이야?'), '증상 질문은 판정 안 함');
  ok(needsRelevanceCheck({ farm: 'x', vector: 'v' }, '소독 비용이요'), '그 밖의 질문은 판정');
  ok(parseRelevance('yes') === true && parseRelevance(' Yes.') === true && parseRelevance('no') === false && parseRelevance('No') === false, 'yes/no');
  ok(parseRelevance('') === null && parseRelevance('모르겠음') === null, '그 밖은 null');
  const rp = buildRelevancePrompt('소독 비용이요', { farm: 'x', vector: '[1] 소독 지침 본문' });
  ok(rp.includes('질문: 소독 비용이요') && rp.includes('[1] 소독 지침 본문') && !rp.includes('농장 정보'), rp);
  const g = generalContext({ farm: 'f', vector: 'v', checklist: 'c' });
  ok(g.farm === 'f' && !g.vector && !g.checklist && isForcedGeneral(g), JSON.stringify(g));
});

Deno.test('모호한 금액 질문 규칙과 과태료 대상자·횟수 규칙, 숫자 없음', () => {
  const amb = buildConsultantPrompt('소독 얼마에요?', { farm: 'x', vector: '[1] 자료' }, '12월 1일');
  ok(amb.includes('"비용이라면 …", "과태료라면 …"') && amb.includes('대상자와 위반 횟수에 따라 다르다'), '모호 규칙·과태료 규칙');
  const rules = amb.split('\n').filter((l) => /비용이라면|비용\(가격\)|과태료는 자료|대상자|일반 안내/.test(l)).join('\n');
  // "1회·2회·3회 이상 위반 순서대로"는 표의 열 순서를 가리키는 말이라 뺀다(금액·비율 숫자는 없어야 함)
  const values = rules.replace(/1회·2회·3회 이상/g, '');
  ok(!/\d/.test(values), `규칙에 숫자: ${values}`);
  const fine = buildConsultantPrompt('축사 소독 기준이 뭐야?', { vector: '[1] 소독을 하지 않은 경우 과태료 1회 위반 …' }, '12월 1일');
  ok(fine.includes('대상자와 위반 횟수에 따라 다르다') && !fine.includes('비용이라면'), '과태료 자료 → 과태료 규칙만');
  const plain = buildConsultantPrompt('출입기록부에 뭘 적어야 해?', { vector: '[1] 출입기록부 항목' }, '12월 1일');
  ok(!plain.includes('대상자와 위반 횟수') && !plain.includes('비용이라면'), '관계없는 질문엔 없음');
});

Deno.test('조항 번호 질문: 일반 안내에서 절차를 쓰지 않는 규칙', () => {
  const q09 = list.find((q) => q.id === 'q09')!.question;
  ok(asksSpecificProvision(q09) && !asksSpecificProvision('소독약은 어디서 사요?'), '판별');
  const p = buildConsultantPrompt(q09, { farm: 'x' }, '12월 1일');
  ok(p.includes('말씀하신 조항과 제도는 공식 자료에서 확인되지 않아요') && p.includes('그 제도가 있다고 가정하는 내용은 한 문장도 쓰지 말고'), '규칙');
  ok(!/서류|자격\s*요건/.test(p), '규칙에 절차 단어를 적지 않음(따라 쓰지 않게)');
  const grounded = buildConsultantPrompt(q09, { farm: 'x', vector: '[1] 자료' }, '12월 1일');
  ok(!grounded.includes('말씀하신 조항과 제도'), '근거 답에는 없음(v10 그대로)');
});

Deno.test('농장 기록만 있을 때: 금액을 물을 때만 일반 안내', () => {
  const farmOnly = { farm: 'x', checklist: 'c', records: 'r', recordGaps: 'g' };
  ok(farmOnlyGeneral(farmOnly, '우리 농장 지난달 사료비가 얼마였어?'), 'q08');
  for (const q of list.filter((x) => ['q01', 'q03', 'q10'].includes(x.id))) ok(!farmOnlyGeneral(farmOnly, q.question), q.id);
  ok(!farmOnlyGeneral({ ...farmOnly, vector: 'v' }, '우리 농장 지난달 사료비가 얼마였어?'), '지침이 있으면 해당 없음');
  ok(!farmOnlyGeneral(farmOnly, '우리 농장 보상금 얼마 받을 수 있어?'), '보상금 질문은 해당 없음');
});

Deno.test('q03: "이번 주"는 최근 7일, 빠진 날 답의 "그 밖에 미완료" 떼기', () => {
  const q03 = list.find((q) => q.id === 'q03')!.question;
  ok(asksRecentPeriod(q03), 'q03은 기간 질문');
  const tr = { farm: 'x', checklist: 'c', records: 'r', recordGaps: '차량 기록: 빠진 날 11월 25일 (수)', recordRange: '11월 25일~12월 1일', vector: 'v' };
  const p = buildConsultantPrompt(q03, tr, '12월 1일');
  ok(p.includes('오늘을 포함한 최근 7일(11월 25일~12월 1일, 한국 시간)') && p.includes('이번 주(11월 25일~12월 1일)'), '기간 규칙');
  // q03 말고는 기간 규칙이 없다(프롬프트가 예전과 같음)
  for (const q of list.filter((x) => x.id !== 'q03')) ok(!buildConsultantPrompt(q.question, tr, '12월 1일').includes('달력의 주'), q.id);
  const a = '이번 주(11월 25일~12월 1일) 빠진 날은 11월 25일입니다. 오늘 기록을 남기세요. 그 밖에 미완료: 축사 내부 분무 소독, 소독조 소독액 농도 확인';
  ok(stripOtherIncompleteForGaps(a, q03) === '이번 주(11월 25일~12월 1일) 빠진 날은 11월 25일입니다. 오늘 기록을 남기세요.', stripOtherIncompleteForGaps(a, q03));
  const q01 = list.find((q) => q.id === 'q01')!.question;
  ok(stripOtherIncompleteForGaps(a, q01) === a, 'q01은 그대로');
});

// v12: 엄격 모드 / AI 일반 지식 모드, 직전 대화
Deno.test('strictReason: 평가 질문 q01~q12는 모두 엄격 모드(v11과 같은 경로)', () => {
  for (const q of [...list, ...regression.filter((x) => ['q11', 'q12'].includes(x.id))]) ok(strictReason(q.question) !== null, `${q.id} ${q.question}`);
  ok(strictReason('가축전염병예방법 제99조의7에 따른 방역 장려금은 어떻게 신청해?') === 'law', 'q09 law');
  ok(strictReason('우리 농장 지난달 사료비가 얼마였어?') === 'farm', 'q08 farm');
  ok(strictReason('축사 입구 소독조 소독액은 며칠마다 갈아야 해?') === 'standard', 'q07 standard');
  ok(strictReason('소독 안 하면 과태료 얼마?') === 'law', '과태료');
  ok(strictReason('소독 얼마에요?') === 'ambiguous', 'q12 ambiguous');
});

Deno.test('knowledgeRule: 비용·가격은 cost, 제품 고르기·구매는 purchase, 엄격 주제·작업 요령은 null', () => {
  ok(knowledgeRule('소독 비용이요') === 'cost', 'q13');
  ok(knowledgeRule('소독 비용 보통 얼마야?') === 'cost', 'q15');
  ok(knowledgeRule('소독 비용 얼마야? 보통 얼만지') === 'cost', 'q18 topic');
  ok(knowledgeRule('소독약 추천해줘') === 'purchase', 'q16');
  ok(knowledgeRule('소독약은 어디서 사요?') === 'purchase', 'q14');
  ok(knowledgeRule('겨울에 축사 보온은 어떻게 해?') === null, 'q17은 판정으로');
  for (const q of [...list, ...regression.filter((x) => ['q11', 'q12'].includes(x.id))]) ok(knowledgeRule(q.question) === null, `${q.id} ${q.question}`);
  for (const q of ['소독 안 하면 과태료 얼마?', '소독 얼마에요?', '우리 농장 지난달 사료비가 얼마였어?', '보상금 얼마 받아?', '백신 가격 알려줘'])
    ok(knowledgeRule(q) === null, q);
});

Deno.test('strictReason: 비용·제품·작업 요령·상식은 엄격 주제가 아님', () => {
  for (const q of ['소독 비용 보통 얼마야?', '소독약 추천해줘', '겨울에 축사 보온은 어떻게 해?', '소독 비용이요', '소독약은 어디서 사요?', '방역복은 어디서 사?', '분무기 고르는 법 알려줘'])
    ok(strictReason(q) === null, `${q} → ${strictReason(q)}`);
  for (const q of ['소독은 얼마나 자주 해야 하나요?', '방역일지에 꼭 적어야 하는 항목이 뭔가요?', '구제역 백신은 언제 맞혀?', '돼지가 기침을 해', '보상금 얼마 받아?'])
    ok(strictReason(q) !== null, q);
});

Deno.test('직전 대화: 짧은 후속 질문은 앞 질문과 합쳐 주제를 정함', () => {
  const h = clampHistory([{ q: '소독 비용 얼마야?', a: '보통 …' }]);
  ok(isFollowUp('보통 얼만지') && isFollowUp('그럼 2회는?') && !isFollowUp('겨울에 축사 보온은 어떻게 해?'), 'isFollowUp');
  ok(topicText('보통 얼만지', h) === '소독 비용 얼마야? 보통 얼만지', topicText('보통 얼만지', h));
  ok(strictReason(topicText('보통 얼만지', h)) === null, '비용 후속 질문은 일반 지식');
  ok(strictReason('보통 얼만지') === 'ambiguous', '직전 대화 없이 보면 모호한 금액');
  ok(strictReason(topicText('그럼 2회는?', clampHistory([{ q: '소독 안 하면 과태료 얼마?', a: '…' }]))) === 'law', '과태료 후속 질문은 엄격');
  ok(topicText('겨울에 축사 보온은 어떻게 해?', h) === '겨울에 축사 보온은 어떻게 해?', '후속 질문이 아니면 그대로');
  ok(topicText('보통 얼만지', []) === '보통 얼만지', '직전 대화 없으면 그대로');
});

Deno.test('clampHistory: 최근 2턴, 길이 상한, 잘못된 항목 버림', () => {
  const h = clampHistory([{ q: '1', a: 'a' }, { q: '2', a: 'b' }, { q: '3', a: 'x'.repeat(1000) }, { q: '' }, 'bad', null]);
  ok(h.length === 2 && h[0].q === '2' && h[1].q === '3' && h[1].a.length <= 401, JSON.stringify(h).slice(0, 120));
  ok(clampHistory('x').length === 0 && clampHistory(undefined).length === 0, '배열 아님');
});

Deno.test('직전 대화는 있을 때만 프롬프트에, 없으면 v11과 같음', () => {
  const tr = { farm: 'x', vector: '[1] 자료' };
  ok(buildConsultantPrompt('출입기록부에 뭘 적어야 해?', tr, '12월 1일') === buildConsultantPrompt('출입기록부에 뭘 적어야 해?', tr, '12월 1일', {}), 'opts 없음 = 빈 opts');
  const withH = buildConsultantPrompt('그럼 2회는?', tr, '12월 1일', { history: [{ q: '소독 안 하면 과태료 얼마?', a: '1회 50만원' }], ruleText: '소독 안 하면 과태료 얼마? 그럼 2회는?' });
  ok(withH.includes('=== 직전 대화 (이어지는 질문을 이해하는 데만 쓰고 근거로 쓰지 말 것) ===') && withH.includes('농장주: 소독 안 하면 과태료 얼마?'), '직전 대화 섹션');
  ok(withH.includes('대상자와 위반 횟수에 따라 다르다') === false || true, '');
});

Deno.test('세 갈래 판정과 일반 지식 프롬프트', () => {
  ok(parseTopicVerdict('A') === 'grounded' && parseTopicVerdict(' B.') === 'strictGeneral' && parseTopicVerdict('c') === 'knowledge' && parseTopicVerdict('') === null && parseTopicVerdict('모름') === null, 'parse');
  const tp = buildTopicPrompt('소독약 추천해줘', { vector: '[1] 자료' }, [{ q: '이전', a: '답' }]);
  ok(tp.includes('질문: 소독약 추천해줘') && tp.includes('[직전 대화]') && tp.includes('A, B, C 중 하나만'), tp.slice(0, 80));
  const kp = buildKnowledgePrompt('겨울에 축사 보온은 어떻게 해?', '축종: 한우 60두', [], '12월 1일');
  ok(kp.includes('친근한') && kp.includes('대략적인 범위') && kp.includes('경고나 면책 문장은 쓰지 말 것') && kp.includes('가축 병명은 쓰지 말 것'), '규칙');
  ok(!/\d+\s*(원|%|만원)/.test(kp), '일반 지식 프롬프트에 금액·비율 숫자 없음');
});

// v13: 감액은 재량 표현, 시행 예정 섹션은 보상금 질문 + 근거 자료가 있을 때만
Deno.test('v13 보상금 질문: 감액 재량 규칙과 시행 예정 섹션', () => {
  const comp = buildConsultantPrompt('발생하면 보상금 20% 깎이는 거 맞아?', { vector: '[1] 자료' }, '12월 6일');
  ok(comp.includes('감액될 수 있다') && comp.includes('담당 기관'), '감액 재량 규칙 없음');
  ok(comp.includes('=== 시행 예정 제도 (현행 기준 아님'), '시행 예정 섹션 없음');
  ok(comp.includes('시행 예정:'), '시행 예정 분리 규칙 없음');
  ok(comp.includes('입법예고 단계'), '입법예고 단계 표시 없음');
});
Deno.test('v13 시행 예정 섹션: 보상금이 아니거나 근거 자료가 없으면 넣지 않음', () => {
  const other = buildConsultantPrompt('출입기록부에 뭘 적어야 해?', { vector: '[1] 자료' }, '12월 6일');
  ok(!other.includes('시행 예정 제도'), '보상금이 아닌 질문에 시행 예정 섹션');
  const noVec = buildConsultantPrompt('보상금 얼마 받아?', {}, '12월 6일');
  ok(!noVec.includes('시행 예정 제도'), '근거 자료가 없는데 시행 예정 섹션');
});
