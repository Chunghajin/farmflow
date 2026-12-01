// AI 답 아래 "참고한 지침" 표시용 (순수 함수, 외부 import 없음 — scripts/test-source-lines.mjs가 Node로 바로 불러 테스트한다)
//
// 2026-12-01: 예전에는 조각마다 "번호. 문서 제목"과 조각 앞부분 두 줄을 그대로 보여 줘서,
//   과태료 표처럼 한 조각에 여러 행이 있으면 답과 관계없는 행이 보이고 "퍼. 법 제17조… 소독을 하지 않은 경우 —" 같은
//   항목 머리말이 행마다 반복됐다. 이제는
//   - 같은 문서의 조각은 제목 아래에 모은다
//   - 조각마다 답과 가장 많이 겹치는 행(줄이 없으면 문장) 하나만 한 줄로 보여 준다
//   - "머리말 — 행" 형식(별표 행 정리본)은 머리말을 떼고, 바로 위 행과 머리말이 같으면 다시 쓰지 않는다
//   - 행 끝의 "(근거: 법 …)"는 뗀다(짧게)

export type SourceRow = { source: string; chunk: string };
export type SourceLine = { heading?: string; text: string };
export type SourceGroup = { title: string; lines: SourceLine[] };

const HEAD_SEP = ' — ';

// 한 조각을 행으로: 줄바꿈이 있으면 줄, 한 줄이면 "머리말 — 행"은 그대로 한 행, 아니면 문장.
// 문장은 두 글자 이상 낱말 끝의 마침표에서만 나눈다("파. 법 …", "2.10.6 …"처럼 항목 기호 뒤에서 나누지 않게)
function rowsOf(chunk: string): string[] {
  const lines = chunk.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (lines.length > 1) return lines;
  const one = lines[0] ?? '';
  if (one.includes(HEAD_SEP)) return [one];
  return one.split(/(?<=[가-힣]{2}[.。])\s+/).map((s) => s.trim()).filter(Boolean);
}

// "퍼. 법 제17조제2항 전단 또는 제3항을 위반하여 소독을 하지 않은 경우" → "퍼. 소독을 하지 않은 경우"
export function shortHeading(heading: string): string {
  const label = /^([가-힣]\.|\d+\))\s*/.exec(heading)?.[1];
  const i = heading.lastIndexOf('위반하여 ');
  if (i < 0) return heading;
  const rest = heading.slice(i + '위반하여 '.length).trim();
  return rest ? `${label ? label + ' ' : ''}${rest}` : heading;
}

// "머리말 — 행 (근거: …)" → { heading, text }
export function splitRow(row: string): SourceLine {
  const i = row.indexOf(HEAD_SEP);
  const body = (i > 0 ? row.slice(i + HEAD_SEP.length) : row).replace(/\s*\(근거:[^)]*\)\s*$/, '').trim();
  return i > 0 ? { heading: shortHeading(row.slice(0, i).trim()), text: body } : { text: body };
}

// 숫자(+단위)는 띄어쓰기·쉼표를 지워 비교한다: "1,000만원" = "1000 만원"
function numbers(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\d[\d,.]*\s*(만\s*원|원|%|일|회|시간|개월|년)?/g)) out.add(m[0].replace(/[\s,]/g, ''));
  return out;
}
function bigrams(text: string): Set<string> {
  const t = text.replace(/[^가-힣]/g, '');
  const out = new Set<string>();
  for (let i = 0; i + 1 < t.length; i++) out.add(t.slice(i, i + 2));
  return out;
}

// 답과 겹치는 정도: 같은 숫자(단위 포함) 하나에 2점 + 한글 두 글자 묶음이 겹치는 비율(0~1) × 3
export function overlapScore(row: string, answer: string): number {
  const an = numbers(answer);
  let num = 0;
  for (const n of numbers(row)) if (/\D/.test(n) && an.has(n)) num++;   // 단위 없는 맨숫자(조항 번호 등)는 세지 않음
  const rb = bigrams(row);
  const ab = bigrams(answer);
  let hit = 0;
  for (const b of rb) if (ab.has(b)) hit++;
  return num * 2 + (rb.size ? (hit / rb.size) * 3 : 0);
}

// 조각에서 답과 가장 많이 겹치는 행 하나 (같으면 앞 행)
export function pickSourceLine(chunk: string, answer: string): SourceLine {
  const rows = rowsOf(chunk);
  let best = rows[0] ?? chunk.trim();
  let bestScore = -1;
  for (const r of rows) {
    const s = overlapScore(splitRow(r).text, answer);
    if (s > bestScore) { best = r; bestScore = s; }
  }
  return splitRow(best);
}

// 문서 제목별로 모으고, 같은 문서 안에서는 같은 행을 한 번만, 바로 위와 같은 머리말은 다시 쓰지 않는다
export function groupSources(sources: SourceRow[], answer: string, label: (source: string) => string): SourceGroup[] {
  const groups: SourceGroup[] = [];
  for (const s of sources) {
    const title = label(s.source);
    let g = groups.find((x) => x.title === title);
    if (!g) { g = { title, lines: [] }; groups.push(g); }
    const line = pickSourceLine(s.chunk, answer);
    if (!line.text || g.lines.some((l) => l.text === line.text)) continue;
    g.lines.push(line);
  }
  // 같은 머리말의 행을 붙여 놓고(처음 나온 자리 기준, 안정 정렬) 머리말은 바로 위 행과 다를 때만 남긴다
  for (const g of groups) {
    const firstAt = (l: SourceLine, i: number) => (l.heading ? g.lines.findIndex((x) => x.heading === l.heading) : i);
    g.lines = g.lines.map((l, i) => ({ l, i, k: firstAt(l, i) })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.l);
    let prev: string | undefined;
    g.lines = g.lines.map((l) => {
      const shown = l.heading && l.heading !== prev ? l.heading : undefined;
      if (l.heading) prev = l.heading;
      return shown ? l : { text: l.text };
    });
  }
  return groups;
}
