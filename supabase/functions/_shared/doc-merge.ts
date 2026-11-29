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
