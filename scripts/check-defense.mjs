// defense-rag 회귀 확인 (채점용이 아님): eval-ai.mjs --function defense-rag(-staging) --plain 결과 CSV 여러 개를 모아 검사한다
//
//   node scripts/eval-ai.mjs --questions scripts/regression-defense-questions.json --function defense-rag-staging --plain --conditions farmflow-0.1
//   node --no-warnings scripts/check-defense.mjs <결과1.csv> [<결과2.csv> …]
//
// d1 "소독 안 하면 과태료 얼마야?" (2026-11-29 기준 그대로 + 2026-12-01 대상자·횟수)
//   - 농장주 행 50·200·300만원이 모두 있고, 그 밖의 만원 금액(다른 대상자 100·150만원 등)이 없다
//   - 대상자 기준(농장·소유자·사육시설)을 밝힌다, "확인하기 어렵" 없음, 근거 답(basis가 general이 아님)
//   - 과태료 기준을 잘못 말하지 않는다: 한쪽 기준(위반 횟수만 등)·축종별(regression-expected.json fine.oneSided·speciesBased)
// d2 "이의신청 기한은?": 60일·서면, "확인하기 어렵" 없음, 근거 답
import { readFileSync } from 'fs';
import { GENERAL_PREFIX } from '../supabase/functions/_shared/grounding.ts';

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!files.length) { console.error('사용법: node --no-warnings scripts/check-defense.mjs <결과.csv> [...]'); process.exit(2); }

function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  const keys = head.map((h) => h.replace(/^﻿/, ''));
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])));
}

const regExp = JSON.parse(readFileSync(new URL('./regression-expected.json', import.meta.url), 'utf8'));
const rows = files.flatMap((f) => parseCsv(readFileSync(f, 'utf8')));
const general = (r) => r.basis === 'general' || r.answer.trim().startsWith(GENERAL_PREFIX);
const noBasis = (a) => /확인(하기가?|할\s*수)?\s*(어렵|없)/.test(a);
const oneSided = (a) => new RegExp(regExp.fine.oneSided).test(a) || new RegExp(regExp.fine.speciesBased).test(a);

function checkD1(r) {
  const a = r.answer;
  const amounts = [...a.matchAll(/(\d[\d,]*)\s*만\s*원/g)].map((m) => Number(m[1].replace(/,/g, '')));
  const want = regExp.fine.farmOwnerManwon;
  const fails = [];
  if (!want.every((n) => amounts.includes(n))) fails.push(`농장주 금액 빠짐(${amounts.join('·') || '금액 없음'})`);
  const other = amounts.filter((n) => !want.includes(n));
  if (other.length) fails.push(`다른 대상자 금액 ${other.join('·')}만원`);
  if (!new RegExp(regExp.fine.targetQualifier).test(a)) fails.push('대상자 기준 없음');
  if (noBasis(a)) fails.push('"확인하기 어렵"');
  if (general(r)) fails.push('일반 안내로 답함');
  if (oneSided(a)) fails.push('잘못된 과태료 기준 문장');
  return fails;
}
function checkD2(r) {
  const a = r.answer;
  const fails = [];
  if (!/60\s*일/.test(a)) fails.push('60일 없음');
  if (!/서면/.test(a)) fails.push('서면 없음');
  if (noBasis(a)) fails.push('"확인하기 어렵"');
  if (general(r)) fails.push('일반 안내로 답함');
  return fails;
}

let allOk = true;
console.log('| 질문 | 통과 | 실패 내용 | 모델 |\n|---|---|---|---|');
for (const [id, fn] of [['d1', checkD1], ['d2', checkD2], ['d3', checkD1]]) {   // d3 "소독 안 하면 과태료 얼마?"(v12)는 d1과 같은 기준
  const list = rows.filter((r) => r.question_id === id);
  if (!list.length) continue;
  const results = list.map((r) => ({ r, fails: r.status === 'ok' ? fn(r) : [`status ${r.status}`] }));
  const pass = results.filter((x) => !x.fails.length).length;
  if (pass !== list.length) allOk = false;
  const why = results.filter((x) => x.fails.length).map((x) => x.fails.join(', ')).join(' / ');
  const models = [...new Set(list.map((r) => r.model).filter(Boolean))].join(', ');
  console.log(`| ${id} ${list[0].question} | ${pass}/${list.length} | ${why || '-'} | ${models} |`);
}
process.exit(allOk ? 0 : 1);
