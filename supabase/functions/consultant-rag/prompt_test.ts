// consultant-rag/prompt.ts 단위 테스트 (v4: 체크리스트·기록을 넣을 질문 판별)
//   deno test supabase/functions/consultant-rag/prompt_test.ts
import { asksAboutFarm, CONSULTANT_PROMPT_VERSION } from './prompt.ts';

const ok = (c: boolean, msg: string) => { if (!c) throw new Error(msg); };
const questions = JSON.parse(await Deno.readTextFile(new URL('../../../scripts/eval-questions.json', import.meta.url)));
const list: { id: string; question: string }[] = Array.isArray(questions) ? questions : questions.questions;

Deno.test('v4 버전 문자열', () => ok(CONSULTANT_PROMPT_VERSION === 'v4-2026-11-29', CONSULTANT_PROMPT_VERSION));

Deno.test('asksAboutFarm: 평가 질문 q01~q10', () => {
  // 우리 농장 상태·기록·할 일: q01(오늘 못 한), q02(우리 농장 추가 조치), q03(이번 주 빠진 날), q08(우리 농장 사료비)
  const farm = new Set(['q01', 'q02', 'q03', 'q08']);
  for (const q of list) ok(asksAboutFarm(q.question) === farm.has(q.id), `${q.id} ${q.question} → ${asksAboutFarm(q.question)}`);
});

Deno.test('asksAboutFarm: 지침만 묻는 질문은 아님', () => {
  for (const q of ['농장 출입기록부에는 뭘 적어야 해?', '소독은 얼마나 자주 해야 하나요?', '방역수칙을 안 지키면 과태료가 나와?', '구제역 백신은 언제 맞혀야 하나요?'])
    ok(!asksAboutFarm(q), q);
  for (const q of ['오늘 뭐부터 해야 해?', '이번 주 소독 기록 빠진 날 있어?', '저희 농장 체크리스트 현황 알려줘', '아직 안 한 일 알려줘', '내 농장 방역 완료됐어?'])
    ok(asksAboutFarm(q), q);
});
