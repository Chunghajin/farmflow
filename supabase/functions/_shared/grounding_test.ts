import { normalizeLawText } from './grounding.ts';

const eq = (a: unknown, b: unknown) => { if (a !== b) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`); };

Deno.test('100분의 N → N%', () => {
  eq(normalizeLawText('가축평가액의 100분의 60에 해당하는 금액'), '가축평가액의 60%에 해당하는 금액');
  eq(normalizeLawText('100분의 5, 100 분의 10'), '5%, 10%');
  eq(normalizeLawText('2분의 1 범위에서 줄일 수 있다'), '2분의 1 범위에서 줄일 수 있다');
});
