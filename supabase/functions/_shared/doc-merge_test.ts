import { mergeDocRows, pickDocRows, type DocRow } from './doc-merge.ts';

const eq = (a: unknown, b: unknown) => {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${x} !== ${y}`);
};
const r = (id: number, similarity: number, source = 's', chunk = `c${id}`): DocRow => ({ id, source, chunk, similarity });

Deno.test('처음 결과를 버리지 않고 합쳐 유사도 순으로', () => {
  const first = [r(1, 0.81), r(2, 0.78)];
  const retry = [r(3, 0.85), r(4, 0.70)];
  eq(mergeDocRows(first, retry).map((d) => d.id), [3, 1, 2, 4]);
});

Deno.test('같은 청크는 한 번만, 유사도는 큰 쪽', () => {
  const merged = mergeDocRows([r(1, 0.80), r(2, 0.75)], [r(2, 0.83), r(1, 0.79)]);
  eq(merged.map((d) => [d.id, d.similarity]), [[2, 0.83], [1, 0.80]]);
});

Deno.test('id가 없으면 출처+본문으로 중복 판단', () => {
  const a = { source: '별표 3', chunk: '퍼. 소독', similarity: 0.8 };
  const b = { source: '별표 3', chunk: '퍼. 소독', similarity: 0.7 };
  const c = { source: '별표 2', chunk: '퍼. 소독', similarity: 0.7 };
  eq(mergeDocRows([a], [b, c]).length, 2);
});

Deno.test('유사도가 같으면 먼저 찾은 쪽이 앞', () => {
  eq(mergeDocRows([r(1, 0.8)], [r(2, 0.8)]).map((d) => d.id), [1, 2]);
});

Deno.test('빈 결과와 합쳐도 그대로', () => {
  eq(mergeDocRows([r(1, 0.8), r(2, 0.7)], []).map((d) => d.id), [1, 2]);
  eq(mergeDocRows([], []).length, 0);
});

Deno.test('pickDocRows: 추가 검색의 1순위는 유사도가 낮아도 남긴다', () => {
  const main = [r(1, 0.90), r(2, 0.89), r(3, 0.88), r(4, 0.87)];
  const extraA = [r(5, 0.75), r(6, 0.74)];
  const extraB = [r(1, 0.95)];                      // 이미 있는 조각이면 중복 없이
  eq(pickDocRows([main, extraA, extraB], 3, 0.68).map((d) => d.id), [1, 2, 5]);
});

Deno.test('pickDocRows: 기준값 아래는 1순위라도 빼고, limit을 넘지 않는다', () => {
  eq(pickDocRows([[r(1, 0.9), r(2, 0.8)], [r(3, 0.5)]], 5, 0.68).map((d) => d.id), [1, 2]);
  eq(pickDocRows([[r(1, 0.9), r(2, 0.8), r(3, 0.7)]], 2, 0.68).map((d) => d.id), [1, 2]);
});
