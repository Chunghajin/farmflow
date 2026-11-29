// _shared/llm.ts 대체 조건 단위 테스트 (네트워크 없이 fetch를 바꿔 끼움)
//   deno test --allow-env supabase/functions/_shared/llm_test.ts
// 배포 번들에는 들어가지 않는다(함수 index.ts가 import하지 않음).
import { llmGenerateDetailed, unusableReason } from './llm.ts';

function assertEq<T>(a: T, b: T, msg = '') {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} 기대 ${JSON.stringify(b)}, 실제 ${JSON.stringify(a)}`);
}

const ysaiOk = (content: string, finish = 'stop') =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }], usage: {} }), { status: 200 });
const geminiOk = (text: string, finish = 'STOP') =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: finish }], usageMetadata: {} }), { status: 200 });

// 체인: ysai:a → gemini:gemini-b. 호출 순서대로 응답을 돌려준다
async function run(responses: (() => Response | Promise<Response>)[], deadline?: number) {
  Deno.env.set('LLM_TEXT_CHAIN', 'ysai:a,gemini:gemini-b');
  Deno.env.set('YSAI_API_KEY', 'test');
  Deno.env.set('GEMINI_KEY', 'test');
  const calls: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = ((url: string) => {
    calls.push(String(url).includes('generativelanguage') ? 'gemini' : 'ysai');
    const next = responses.shift();
    if (!next) throw new Error('예상보다 많이 호출');
    return Promise.resolve(next());
  }) as typeof fetch;
  const log = console.log, err = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    const r = await llmGenerateDetailed('text', 'test', { parts: [{ text: 'q' }], maxOutputTokens: 100, deadline })
      .then((x) => ({ ok: true as const, ...x }), (e) => ({ ok: false as const, error: String(e?.message ?? e) }));
    return { r, calls };
  } finally {
    globalThis.fetch = orig; console.log = log; console.error = err;
  }
}

Deno.test('unusableReason: 빈 답·잘린 답만 실패', () => {
  assertEq(unusableReason('', 'stop'), 'empty');
  assertEq(unusableReason('  \n', null), 'empty');
  assertEq(unusableReason('답', 'length'), 'truncated');
  assertEq(unusableReason('답', 'MAX_TOKENS'), 'truncated');
  assertEq(unusableReason('답', 'stop'), null);
  assertEq(unusableReason('답', 'STOP'), null);
  assertEq(unusableReason('답', null), null);
});

Deno.test('정상 답은 첫 공급자에서 끝남', async () => {
  const { r, calls } = await run([() => ysaiOk('답')]);
  assertEq(calls, ['ysai']);
  assertEq(r.ok && [r.provider, r.fallback], ['ysai', false]);
});

for (const [name, first] of [
  ['200 빈 답', () => ysaiOk('')],
  ['200 <think>만 있는 답', () => ysaiOk('<think>생각</think>')],
  ['200 잘린 답(length)', () => ysaiOk('반쯤 쓴 답', 'length')],
  ['401 키 문제', () => new Response('unauthorized', { status: 401 })],
  ['403 키 문제', () => new Response('forbidden', { status: 403 })],
  ['503 과부하', () => new Response('busy', { status: 503 })],
] as [string, () => Response][]) {
  Deno.test(`${name} → 다음 공급자로 대체`, async () => {
    const { r, calls } = await run([first, () => geminiOk('대체 답')]);
    assertEq(calls, ['ysai', 'gemini'], name);
    assertEq(r.ok && [r.provider, r.text, r.fallback], ['gemini', '대체 답', true], name);
  });
}

Deno.test('Gemini MAX_TOKENS로 잘린 답도 실패(체인 끝이면 오류)', async () => {
  const { r } = await run([() => ysaiOk(''), () => geminiOk('잘린', 'MAX_TOKENS')]);
  assertEq(r.ok, false);
  assertEq(!r.ok && r.error, 'test 오류: 잘린 답');
});

Deno.test('400 요청 문제는 대체하지 않음', async () => {
  const { r, calls } = await run([() => new Response('bad', { status: 400 })]);
  assertEq(calls, ['ysai']);
  assertEq(!r.ok && r.error, 'test 오류: 400');
});

Deno.test('시간 예산이 5초 미만으로 남으면 다음 공급자를 부르지 않음', async () => {
  const { r, calls } = await run([() => new Response('busy', { status: 503 })], Date.now() + 3000);
  assertEq(calls, [], '남은 3초라 첫 공급자도 안 부름');
  assertEq(!r.ok && r.error, 'test 오류: 시간 예산 초과');
});

Deno.test('시간 예산 안이면 정상 대체', async () => {
  const { r, calls } = await run([() => new Response('busy', { status: 503 }), () => geminiOk('대체 답')], Date.now() + 60_000);
  assertEq(calls, ['ysai', 'gemini']);
  assertEq(r.ok && r.provider, 'gemini');
});
