// 법령 검색 결과 합치기 (순수 함수, 외부 import 없음) — defense-rag 질문 재작성 후 재검색용 (2026-11-29)
// 재작성한 질문으로 다시 찾은 결과로 처음 결과를 "바꾸면" 처음 찾은 근거가 사라진다.
// 운영에서 "소독 안 하면 과태료 얼마야?"가 관련성 ambiguous → 재작성 → 재검색으로 별표 3 퍼목(과태료) 청크가 빠지고
// 별표 2(보상금 감액) 청크만 남아 "과태료 금액은 확인하기 어렵다"고 답했다(11번 중 1번).
// → 두 결과를 합치고(같은 청크는 한 번만, 유사도는 큰 쪽) 유사도 큰 순으로 정렬한다. 유사도가 같으면 먼저 찾은 쪽이 앞.

export interface DocRow {
  id?: number | string | null;
  source: string;
  chunk: string;
  similarity: number;
}

const keyOf = (r: DocRow) => (r.id != null ? `id:${r.id}` : `t:${r.source}\u0000${r.chunk}`);

export function mergeDocRows(...lists: DocRow[][]): DocRow[] {
  const byKey = new Map<string, { row: DocRow; order: number }>();
  let order = 0;
  for (const list of lists) {
    for (const row of list) {
      const k = keyOf(row);
      const prev = byKey.get(k);
      if (!prev) byKey.set(k, { row, order: order++ });
      else if (row.similarity > prev.row.similarity) byKey.set(k, { row, order: prev.order });
    }
  }
  return [...byKey.values()]
    .sort((a, b) => (b.row.similarity - a.row.similarity) || (a.order - b.order))
    .map((x) => x.row);
}

// 여러 검색 결과에서 최대 limit개를 고른다. 각 추가 검색(lists[1..])의 1순위(minSimilarity 이상)는 반드시 남기고,
// 나머지는 합친 결과의 유사도 순으로 채운다. 결과는 유사도 순(2026-11-30).
// 왜: consultant 보상금 질문에서 질문 검색 상위가 닭 폐사율 기준 줄로 채워져, 미신고 조항을 찾으려고 따로 돌린
// 검색 문장의 1순위가 유사도 순 자르기에서 밀려났다(별표 2 자목 줄은 앞부분이 같아 유사도가 비슷하다).
export function pickDocRows(lists: DocRow[][], limit: number, minSimilarity: number): DocRow[] {
  const keyOfRow = (r: DocRow) => (r.id != null ? `id:${r.id}` : `t:${r.source}\u0000${r.chunk}`);
  const merged = mergeDocRows(...lists).filter((r) => r.similarity >= minSimilarity);
  const chosen = new Map<string, DocRow>();
  for (const list of lists.slice(1)) {
    const top = list.filter((r) => r.similarity >= minSimilarity).sort((a, b) => b.similarity - a.similarity)[0];
    if (top && chosen.size < limit) {
      const k = keyOfRow(top);
      chosen.set(k, merged.find((r) => keyOfRow(r) === k) ?? top);
    }
  }
  for (const r of merged) {
    if (chosen.size >= limit) break;
    const k = keyOfRow(r);
    if (!chosen.has(k)) chosen.set(k, r);
  }
  const order = new Map(merged.map((r, i) => [keyOfRow(r), i]));
  return [...chosen.entries()].sort((a, b) => (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0)).map(([, r]) => r);
}
