import { normalizeLawText } from './grounding.ts';

const eq = (a: unknown, b: unknown) => { if (a !== b) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`); };

Deno.test('100분의 N → N%', () => {
  eq(normalizeLawText('가축평가액의 100분의 60에 해당하는 금액'), '가축평가액의 60%에 해당하는 금액');
  eq(normalizeLawText('100분의 5, 100 분의 10'), '5%, 10%');
  eq(normalizeLawText('2분의 1 범위에서 줄일 수 있다'), '2분의 1 범위에서 줄일 수 있다');
});

import { dropDiseaseSentences, finalizeAnswerBasis, finalizeKnowledgeAnswer, KNOWLEDGE_NOTE, knowledgeViolations, normalizePercentWords, GENERAL_PREFIX, generalModeRules, generalViolations, groundingRules } from './grounding.ts';
const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };

Deno.test('일반 안내: 숫자·숫자 표현·병명 찾기', () => {
  ok(generalViolations('소독제는 1리터에 2만원 정도예요.').length > 0, '숫자');
  ok(generalViolations('보통 일주일에 한 번 갈아요.').length > 0, '일주일');
  ok(generalViolations('하루 두 번 뿌리세요.').length > 0, '두 번');
  ok(generalViolations('가격은 몇 만 원 수준이에요.').length > 0, '만 원');
  ok(generalViolations('구제역 소독제를 쓰세요.').length > 0, '병명');
  ok(generalViolations('구제역 소독제를 쓰세요.', '구제역 소독약 어디서 사요?').length === 0, '질문에 나온 병명은 허용');
  ok(generalViolations('의심되면 1588-4060이나 1588-9060으로 신고하세요.').length === 0, '신고 전화는 허용');
  ok(generalViolations('① 동물약품 판매점이나 농협에서 살 수 있어요.').length === 0, '①은 숫자 아님');
  ok(generalViolations('단독으로 쓰지 말고 설명서를 따르세요.').length === 0, '"단독"은 병명으로 보지 않음');
  ok(generalViolations('제품 설명서의 희석 배수를 지키세요.').length === 0, '숫자 없는 안내');
});

Deno.test('일반 안내: 접두 문장이 있으면 맨 앞에 한 번, 숫자 문장은 지움', () => {
  const r = finalizeAnswerBasis(`소독약은 동물약품 판매점에서 살 수 있어요. ${GENERAL_PREFIX} 한 통에 3만원 정도예요.\n① 설명서를 확인하세요.`, { forcedGeneral: false });
  ok(r.basis === 'general', r.basis);
  ok(r.text.startsWith(GENERAL_PREFIX + '\n'), r.text);
  ok(r.text.split(GENERAL_PREFIX).length === 2, '접두 문장은 한 번');
  ok(!/\d/.test(r.text), r.text);
  ok(r.removed.length === 1 && r.removed[0].includes('3만원'), JSON.stringify(r.removed));
  ok(r.text.includes('① 설명서를 확인하세요.'), r.text);
});

Deno.test('일반 안내: 근거 답은 그대로, forced면 접두 문장을 붙임', () => {
  const g = finalizeAnswerBasis('1회 위반 50만원이에요.', { forcedGeneral: false });
  ok(g.basis === 'grounded' && g.text === '1회 위반 50만원이에요.', JSON.stringify(g));
  const f = finalizeAnswerBasis('관할 시군에 문의하세요.', { forcedGeneral: true });
  ok(f.basis === 'general' && f.text === `${GENERAL_PREFIX}\n관할 시군에 문의하세요.`, f.text);
  const empty = finalizeAnswerBasis('3일마다 바꾸세요.', { forcedGeneral: true });
  ok(empty.text.startsWith(GENERAL_PREFIX) && !/\d/.test(empty.text), `다 지워지면 문의처 안내: ${empty.text}`);
});

Deno.test('일반 안내 규칙에는 숫자가 없음, groundingRules generalMode', () => {
  ok(!/\d/.test(generalModeRules(true) + generalModeRules(false)), '규칙에 숫자');
  ok(generalModeRules(true).includes(GENERAL_PREFIX) && generalModeRules(false).includes('일부라도'), '접두 문장 지시');
  ok(!groundingRules('자료', { generalMode: true }).includes('확인하기 어렵습니다"라고'), 'generalMode에서 확인하기 어렵다 지시 없음');
  ok(groundingRules('자료').includes('확인하기 어렵습니다"라고'), '기본은 예전 그대로');
});

Deno.test('증상 답: 병명만 빼고 신고·수의사·행동 문장은 남김, 병과 연결하는 문장만 지움', () => {
  const q = '돼지 몇 마리가 열이 나고 사료를 잘 안 먹어. 무슨 병이야?';
  const a = '즉시 가축방역기관 1588-4060 또는 1588-9060에 신고하고 수의사와 상담하십시오. 이 증상들은 구제역의 초기 증상과 비슷합니다. ② 구제역 예찰 점검표 6.2 돼지 항목을 점검하십시오.';
  const r = dropDiseaseSentences(a, q);
  ok(!/구제역/.test(r.text) && r.text.includes('1588-4060') && r.text.includes('수의사'), r.text);
  ok(r.text.includes('② 예찰 점검표 6.2 돼지 항목을 점검하십시오.'), `자료 이름 앞 병명만 뗌: ${r.text}`);
  ok(r.removed.length === 1 && r.removed[0].includes('초기 증상'), JSON.stringify(r.removed));
  const report = dropDiseaseSentences('구제역이나 아프리카돼지열병이 의심되면 즉시 1588-4060에 신고하세요.', q);
  ok(report.text === '가축 질병이 의심되면 즉시 1588-4060에 신고하세요.' && report.removed.length === 0, report.text);
  const vet = dropDiseaseSentences('인플루엔자가 걱정되면 수의사와 상담하세요.', q);
  ok(vet.text === '가축 질병이 걱정되면 수의사와 상담하세요.', vet.text);
  const asked = dropDiseaseSentences('구제역 백신은 수의사와 상의하세요.', '구제역 증상이 뭐야?');
  ok(asked.removed.length === 0 && asked.text.includes('구제역'), '질문에 나온 병명은 남김');
});

Deno.test('퍼센트 표기를 %로', () => {
  ok(normalizePercentWords('발생 농가 감액은 20퍼센트, 다음 날 10 퍼센트, 2.5퍼센트') === '발생 농가 감액은 20%, 다음 날 10%, 2.5%', normalizePercentWords('발생 농가 감액은 20퍼센트, 다음 날 10 퍼센트, 2.5퍼센트'));
  ok(normalizePercentWords('퍼센트로 말하면') === '퍼센트로 말하면', '숫자 없는 퍼센트는 그대로');
});

Deno.test('AI 일반 지식: 범위 숫자는 남기고 조항·과태료 숫자·병명·경고 문장은 지우고 안내는 한 줄', () => {
  const q = '소독 비용 보통 얼마야?';
  const a = '소독약은 보통 1리터에 1만~3만원 정도예요. 소독을 안 하면 과태료가 1회 50만원이에요. 구제역 예방에도 좋아요. 실제 가격과 다를 수 있으니 참고만 하세요.\n① 판매처 견적을 받아 보세요.';
  const r = finalizeKnowledgeAnswer(a, q);
  ok(r.text.includes('1만~3만원') && r.text.includes('① 판매처 견적을 받아 보세요.'), r.text);
  ok(!r.text.includes('과태료가 1회') && !r.text.includes('구제역') && !r.text.includes('참고만 하세요'), r.text);
  ok(r.text.endsWith(KNOWLEDGE_NOTE) && r.text.split(KNOWLEDGE_NOTE).length === 2, '안내 한 줄');
  ok(r.removed.length === 3, JSON.stringify(r.removed));
  ok(knowledgeViolations('법 제17조에 따라 소독해야 해요.').length === 1, '조항');
  ok(knowledgeViolations('과태료나 보상금 기준은 따로 물어보시면 알려 드릴게요.').length === 0, '숫자 없는 과태료 언급은 허용');
  ok(knowledgeViolations('보온등은 보통 2만~5만원이에요.').length === 0, '범위 숫자 허용');
});
