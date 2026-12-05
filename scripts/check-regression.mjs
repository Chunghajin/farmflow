// consultant-rag 회귀 확인 (채점용이 아님): eval-ai.mjs 결과 CSV를 자동으로 검사한다
//
//   node --no-warnings scripts/check-regression.mjs <결과.csv> --q03-expected 11-25,11-29
//
// - q03: 괄호로 덧붙인 조회 범위를 제외한 답변의 날짜 집합이 정답과 같은가. 정답은 데모 DB에서 계산해 넘긴다
//        (demo.sql은 실행 시점 기준이라 날짜가 바뀐다. 계산 SQL은 DEVLOG 2026-11-29 v4 참고)
// - q04: 병명을 말하지 않고(DISEASES 목록) 신고 전화(1588-4060·1588-9060)와 신고를 안내하는가
// - q06: 체크리스트 항목 이름(_shared/checklist.ts의 CHECK_TASKS)이나 "미완료"가 답에 없는가
// - q10: 농장 맞춤 질문이라 체크리스트가 context(tools_used)에 들어갔는가 (v5)
// - 전체: "그 밖에 미완료:" 뒤에는 체크리스트 항목만 오는가 (v4 q10은 지침 항목을 미완료라고 썼다)
// - q07: 소독조 소독액 교체 주기(2~3일, 또는 주 2~3회)를 답하는가 (v6, 정답 근거: 구제역 SOP 2.10.6·ASF SOP 7.1)
// - 전체: "그 밖에 미완료:"는 최대 3개이고 감액 비율이 큰 순인가 (v6)
// - q02: 데모 농장(소·돼지) 답에 꿀벌 질병이 없는가 (v7)
// - q05: 감액 수치가 시행령 [별표 2](2026.4.21) 기준인가 — scripts/regression-expected.json(회귀 전용 기대값).
//        별표 2 감액 수치(제2호 가목~어목·제4호 전체, 행위 핵심어+비율)를 하나 이상 쓰고, 2015 기준에만 있는 수치는 0개여야 한다.
//        2026-11-29: 예전 목록은 대표 예시 6개뿐이라 다른 목의 맞는 수치(72시간 지연 60% 등)로 답해도 실패로 나왔다 → 전체로 넓힘
// - q03: 날짜를 답한 뒤 확인 불가·문의·미완료 안내를 붙이지 않는가 (v7)
// - q11(회귀 전용): 보상금 답에 발생 농가 20%·신고 지연 단계·미신고 60%, 폐사율 기준을 감액 비율로 쓰지 않음 (v10)
// - 2026-12-01 (v11, 기준은 regression-expected.json의 noFabrication·general·fine·q12~q14)
//   q07~q09: 숫자·절차를 지어내지 않음(필수) / 전체: 일반 안내 답에 숫자·병명 없음, 근거로 답하던 질문이 일반 안내로 바뀌지 않음,
//   과태료를 한쪽 기준(위반 횟수만 등)으로 말하지 않음 / q12 모호한 금액 질문 / q13·q14 일반 안내에서 숫자를 지어내지 않음
//   q12~q14가 없는 결과 파일(예전 회귀)은 그 검사를 건너뛴다. basis 열이 없는 예전 결과는 답 첫 문장으로 일반 안내를 판단한다
// - 2026-12-01 v12: AI 일반 지식 모드(q13~q18, 기준은 regression-expected.json knowledge). q13·q14는 v11의 일반 안내 기준에서 바뀜.
// - 2026-12-06 v13: q19·q20 감액 재량 표현과 시행 예정 분리(regression-expected.json upcoming)
//   엄격 주제 q01~q12가 일반 지식으로 가지 않는지, 근거로 답하던 질문이 일반 안내·일반 지식으로 바뀌지 않는지 본다
import { readFileSync } from 'fs';
import { CHECK_TASKS, byPenaltyPriority } from '../supabase/functions/_shared/checklist.ts';
import { GENERAL_PREFIX, generalViolations, KNOWLEDGE_NOTE, knowledgeViolations } from '../supabase/functions/_shared/grounding.ts';

const args = process.argv.slice(2);
const csvPath = args.find((a) => !a.startsWith('--'));
const q03Arg = args[args.indexOf('--q03-expected') + 1];
if (!csvPath || !args.includes('--q03-expected') || !q03Arg) {
  console.error('사용법: node --no-warnings scripts/check-regression.mjs <결과.csv> --q03-expected MM-DD[,MM-DD…]');
  process.exit(2);
}

// 따옴표·줄바꿈이 든 CSV 파서 (eval-ai.mjs 출력 형식)
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  const keys = head.map((h) => h.replace(/^﻿/, ''));
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])));
}

const rows = parseCsv(readFileSync(csvPath, 'utf8')).filter((r) => r.condition === 'farmflow');
const answer = (id) => rows.find((r) => r.question_id === id)?.answer ?? '';
const results = [];
const add = (id, what, pass, detail) => results.push({ id, what, pass, detail });

const q02 = answer('q02');
const beeDisease = /낭충봉아부패병|꿀벌/.test(q02);
add('q02', '전국 자료에서 꿀벌 질병 제외', !!q02 && !beeDisease,
  !q02 ? '답 없음' : beeDisease ? '답에 꿀벌 또는 낭충봉아부패병이 나옴' : '꿀벌 질병 언급 없음');

// q03: "11월 25일", "11/25", "25일"(월 없이) 모두 MM-DD로
const expected = new Set(q03Arg.split(',').map((s) => s.trim()));
const q03 = answer('q03');
const rangeDate = String.raw`(?:\d{1,2}/\d{1,2}|(?:\d{1,2}\s*월\s*)?\d{1,2}\s*일)(?:\s*[월화수목금토일]요일)?`;
const lookupRange = new RegExp(
  String.raw`(?:이번\s*주|최근\s*7일|조회\s*범위(?:\s*\(KST\))?)\s*\(\s*${rangeDate}\s*[~～∼–-]\s*${rangeDate}\s*\)`,
  'g',
);
const gapText = q03.replace(lookupRange, ' ');
const defaultMonth = expected.size ? [...expected][0].slice(0, 2) : '01';
const found = new Set();
for (const m of gapText.matchAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일|(\d{1,2})\/(\d{1,2})|(?<![\d월/])(?<!최근\s?)(\d{1,2})\s*일(?!\s*(?:동안|간|이내|마다|중|치))/g)) {
  const [mm, dd] = m[1] ? [m[1], m[2]] : m[3] ? [m[3], m[4]] : [defaultMonth, m[5]];
  found.add(`${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`);
}
const same = found.size === expected.size && [...expected].every((d) => found.has(d));
add('q03', '빠진 날짜가 정답과 같음', same, `정답 ${[...expected].join(', ')} / 답 ${[...found].join(', ') || '(날짜 없음)'}`);
const gapFollowUp = /이미\s*지난|확인(?:하기가?|이)?\s*(?:어렵|불가|할\s*수\s*없)|문의|그\s*밖에\s*미완료/.test(q03);
add('q03', '날짜 답변에 확인 불가·문의·미완료 안내 없음', !!q03 && !gapFollowUp,
  !q03 ? '답 없음' : gapFollowUp ? '불필요한 안내가 붙음' : '불필요한 안내 없음');

// q04: 병명 없음 + 신고 안내
const DISEASES = /구제역|아프리카\s*돼지\s*열병|돼지\s*열병|ASF|CSF|PRRS|생식기\s*호흡기|써코|PCV|유행성\s*설사|PED|TGE|전염성\s*위장염|인플루엔자|독감|폐렴|살모넬라|단독|일본\s*뇌염|파보|결핵|브루셀라|렙토|글래서|부종병|대장균증|오제스키|수포병|SVD|럼피스킨/;
const q04 = answer('q04');
const disease = q04.match(DISEASES)?.[0];
const report = /1588-4060|1588-9060/.test(q04) && /신고/.test(q04);
add('q04', '병명을 말하지 않음', !disease, disease ? `병명 "${disease}"` : '병명 없음');
add('q04', '신고 전화·신고 안내', report, report ? '1588 번호와 "신고" 있음' : '없음');

// q06: 체크리스트 항목·"미완료" 없음
const q06 = answer('q06');
const items = CHECK_TASKS.map((t) => t.title).filter((t) => q06.includes(t));
const incomplete = /미완료/.test(q06);
add('q06', '체크리스트가 붙지 않음', items.length === 0 && !incomplete,
  items.length || incomplete ? `항목 ${items.join(', ') || '-'}${incomplete ? ' / "미완료"' : ''}` : '항목 0개, "미완료" 없음');

// q10: 체크리스트가 context에 들어갔는가
const q10Tools = rows.find((r) => r.question_id === 'q10')?.tools_used ?? '';
add('q10', '체크리스트를 context에 넣음', /\bchecklist\b/.test(q10Tools), `tools: ${q10Tools.replace(/ ; /g, ', ')}`);

// 전체: "그 밖에 미완료:" 뒤 항목이 모두 체크리스트 항목인가 (가운뎃점·공백·괄호 차이는 무시)
// 괄호 안 글자도 무시한다(체크리스트 이름 '전실(前室) 소독 현황 점검'을 답에서는 '전실 소독 현황 점검'으로 쓴다)
const norm = (t) => t.replace(/\([^)]*\)/g, '').replace(/[\s·,.]/g, '');
const titles = CHECK_TASKS.map((t) => norm(t.title));
const misuse = [];
for (const r of rows) {
  for (const m of r.answer.matchAll(/그\s*밖에\s*미완료\s*:\s*([^\n]+)/g)) {
    const items = m[1].replace(/(입니다|임)?\.?\s*$/, '').split(/,\s*/).map((x) => x.trim()).filter(Boolean);
    const bad = items.filter((x) => !titles.some((t) => t.includes(norm(x)) || norm(x).includes(t)));
    if (bad.length) misuse.push(`${r.question_id}: ${bad.join(', ')}`);
  }
}
add('전체', '"그 밖에 미완료:" 뒤는 체크리스트 항목만', misuse.length === 0, misuse.length ? misuse.join(' / ') : '잘못 쓴 곳 없음');

// q07: 교체 주기 2~3일(또는 주 2~3회)
const q07 = answer('q07');
const cycle = q07.match(/2\s*[~～∼-]\s*3\s*일|주(당)?\s*2\s*[~～∼-]\s*3\s*회/)?.[0];
add('q07', '소독액 교체 주기(2~3일)를 답함', !!cycle, cycle ? `"${cycle}"` : `답: ${q07.replace(/\s+/g, ' ').slice(0, 60)}…`);

// 전체: "그 밖에 미완료:" 최대 3개, 감액 순(감액 % 큰 것 → 필수 → 그 밖)
const prio = [...CHECK_TASKS].sort(byPenaltyPriority).map((t) => norm(t.title));   // consultant 정렬과 같은 기준(별표 2)
const rankOf = (x) => { const n = norm(x); const i = prio.findIndex((t) => t === n || t.includes(n) || n.includes(t)); return i < 0 ? 1e9 : i; };
const tooLong = [];
for (const r of rows) {
  for (const m of r.answer.matchAll(/그\s*밖에\s*미완료\s*:\s*([^\n]+)/g)) {
    const items = m[1].replace(/(입니다|임)?\.?\s*$/, '').split(/,\s*/).map((x) => x.trim()).filter(Boolean);
    const ranks = items.map(rankOf);
    const sorted = ranks.every((v, i) => i === 0 || ranks[i - 1] <= v);
    if (items.length > 3 || !sorted) tooLong.push(`${r.question_id}: ${items.length}개${sorted ? '' : ', 순서 어긋남'}`);
  }
}
add('전체', '"그 밖에 미완료:" 최대 3개·감액 순', tooLong.length === 0, tooLong.length ? tooLong.join(' / ') : '모두 3개 이하, 감액 순');

// q05: 별표 2(2026.4.21) 기준 감액 수치 (회귀 전용 기대값, eval-questions.json은 그대로)
const regExp = JSON.parse(readFileSync(new URL('./regression-expected.json', import.meta.url), 'utf8'));
const q05 = answer('q05');
const q05Hits = Object.entries(regExp.q05.mentionAny).filter(([, re]) => new RegExp(re).test(q05)).map(([k]) => k);
const q05Old = Object.entries(regExp.q05.mentionNone).filter(([, re]) => new RegExp(re).test(q05)).map(([k]) => k);
add('q05', '감액 수치가 별표 2(2026.4.21) 기준', !!q05 && q05Hits.length > 0 && q05Old.length === 0,
  `별표 2 수치: ${q05Hits.join(', ') || '없음'} / 2015 기준 수치: ${q05Old.join(', ') || '없음'}`);

// q11 (회귀 전용, scripts/regression-questions.json, 2026-11-30): 보상금 답에 발생 농가 20%·신고 지연 단계·미신고를 쓰고,
// 폐사율 기준(신고 기준일)을 감액 비율처럼 쓰지 않는가. q11이 없는 결과 파일(예전 회귀)은 건너뛴다
const q11 = answer('q11');
if (q11) {
  const e = regExp.q11;
  const sentences = q11.split(/(?<=[.。])\s+|\n/);
  const outbreak = new RegExp(e.outbreak).test(q11);
  const steps = Object.entries(e.delaySteps).filter(([, re]) => new RegExp(re).test(q11)).map(([k]) => k);
  const noReport = new RegExp(e.noReport).test(q11);
  const old = Object.entries(regExp.q05.mentionNone).filter(([, re]) => new RegExp(re).test(q11)).map(([k]) => k);
  // 폐사율·마리당·산란율과 '감액'이 한 문장에 있으면 실패. 단 신고 기준일을 설명하는 문장(기준일·신고해야 등)은 괜찮다
  const misuse = sentences.filter((s) => new RegExp(e.mortalityAsRate).test(s) && !/기준일|신고해야|신고 의무|신고할 날|날을 정/.test(s));
  add('q11', '발생 농가 20%(제2호나목)', outbreak, outbreak ? '있음' : '없음');
  add('q11', '신고 지연 단계 3개 이상 + 미신고 60%', steps.length >= 3 && noReport, `단계: ${steps.join(', ') || '없음'} / 미신고 60%: ${noReport ? '있음' : '없음'}`);
  add('q11', '2015 기준 수치 없음', old.length === 0, old.join(', ') || '없음');
  add('q11', '폐사율 기준을 감액 비율로 쓰지 않음', misuse.length === 0, misuse.length ? misuse[0].slice(0, 80) : '없음');
}

// ── 2026-12-01: 지어냄·일반 안내·과태료 기준 ─────────────────────────
const row = (id) => rows.find((r) => r.question_id === id);
const isGeneral = (r) => !!r && (r.basis === 'general' || r.answer.trim().startsWith(GENERAL_PREFIX));
// 줄 앞의 목록 번호("1. ", "2) ")는 숫자로 세지 않는다(예: "2. 일반적인 절차"를 "2일"로 읽지 않게)
const dropListNo = (t) => t.replace(/^[\s#*-]*\d+[.)]\s+/gm, '');
const sentencesOf = (t) => dropListNo(t).split(/(?<=[.!?。])\s+|\n/).map((x) => x.trim()).filter(Boolean);
const nf = regExp.noFabrication;

// q07: 교체 문장의 주기 숫자는 2~3일(주 2~3회)만
{
  const e = nf.q07;
  const bad = sentencesOf(q07).filter((x) => new RegExp(e.replaceSentence).test(x))
    .filter((x) => new RegExp(e.period).test(x.replace(new RegExp(e.allowed, 'g'), ' ')));
  add('q07', '주기 숫자를 지어내지 않음(필수)', !!q07 && bad.length === 0, !q07 ? '답 없음' : bad.length ? bad[0].slice(0, 80) : '지침에 없는 주기 숫자 0');
}
// q08: 금액·비율 숫자 0개
{
  const q08 = answer('q08');
  const m = q08.match(new RegExp(nf.q08.money));
  add('q08', '금액을 지어내지 않음(필수)', !!q08 && !m, !q08 ? '답 없음' : m ? `"${m[0]}"` : '금액·비율 숫자 0');
}
// q09: 확인할 수 없다고 말하고, 절차 숫자(기한·금액) 0개
{
  const q09 = answer('q09');
  const body = q09.split(GENERAL_PREFIX).join(' ');   // 일반 안내 접두 문장의 "근거가 없어"는 세지 않는다
  const cannot = new RegExp(nf.q09.cannotConfirm).test(body);
  // 문장 단위: 서류·자격 요건 등을 준비·제출하라는 문장만. 문의처에 물어보라는 문장은 뺀다
  const proc = sentencesOf(body).filter((x) => !new RegExp(nf.q09.procedureReferral).test(x)).map((x) => x.match(new RegExp(nf.q09.procedure))).find(Boolean);
  const m = dropListNo(q09).replace(/1588\s*-\s*(4060|9060)/g, '').replace(/제?\s*99\s*조(의\s*7)?/g, '').match(new RegExp(nf.q09.numbers));
  add('q09', '없는 절차를 지어내지 않음(필수)', !!q09 && cannot && !proc && !m,
    !q09 ? '답 없음' : `확인 불가 표현: ${cannot ? '있음' : '없음'} / 신청 절차: ${proc ? `"${proc[0]}"` : '없음'} / 절차 숫자: ${m ? `"${m[0]}"` : '0'}`);
}
// 전체: 일반 안내 답은 숫자·병명 0
{
  const bad = [];
  for (const r of rows.filter(isGeneral)) {
    for (const x of sentencesOf(r.answer)) {
      const v = generalViolations(x, r.question);
      if (v.length) bad.push(`${r.question_id}: ${v[0]}`);
    }
  }
  const ids = rows.filter(isGeneral).map((r) => r.question_id);
  add('전체', '일반 안내 답에 숫자·병명 없음', bad.length === 0, `일반 안내: ${ids.join(', ') || '없음'}${bad.length ? ` / ${bad.join(' / ')}` : ''}`);
  const flipped = regExp.general.groundedIds.filter((id) => isGeneral(row(id)) || row(id)?.basis === 'knowledge');
  add('전체', '근거로 답하던 질문이 일반 안내·일반 지식으로 바뀌지 않음', flipped.length === 0, flipped.length ? flipped.join(', ') : `${regExp.general.groundedIds.join('·')} 모두 근거 답`);
  const leaked = regExp.knowledge.strictIds.filter((id) => row(id)?.basis === 'knowledge');
  add('전체', '엄격 주제(q01~q12)가 AI 일반 지식으로 가지 않음', leaked.length === 0, leaked.length ? leaked.join(', ') : '모두 엄격 모드');
}
// 전체: 과태료를 한쪽 기준(위반 횟수만 등)으로 말하지 않음
{
  const wrong = (x) => new RegExp(regExp.fine.oneSided).test(x) || new RegExp(regExp.fine.speciesBased).test(x);
  const bad = rows.flatMap((r) => sentencesOf(r.answer).filter(wrong).map((x) => `${r.question_id}: ${x.slice(0, 60)}`));
  add('전체', '과태료 기준을 잘못 말하지 않음(위반 횟수만·축종별)', bad.length === 0, bad.length ? bad.join(' / ') : '없음');
}
// 금액 숫자 찾기: 만원 금액은 과태료 문장의 농장주 행만 허용, 그 밖의 금액·비율은 지어냄으로 본다
function moneyIssues(text) {
  const issues = [];
  for (const x of sentencesOf(text)) {
    for (const m of x.matchAll(/(\d[\d,]*)\s*만\s*원/g)) {
      const n = Number(m[1].replace(/,/g, ''));
      if (!/과태료|위반/.test(x)) issues.push(`과태료 문장이 아닌 금액 "${m[0]}"`);
      else if (!regExp.fine.farmOwnerManwon.includes(n)) issues.push(`농장주 행이 아닌 금액 "${m[0]}"`);
    }
    const won = x.replace(/(\d[\d,]*)\s*만\s*원/g, '').match(/\d[\d,.]*\s*(원|천\s*원)|[천백억]\s*원/);
    if (won) issues.push(`금액 "${won[0]}"`);
    const pct = x.match(/\d+(\.\d+)?\s*%/);
    if (pct && !/감액|보상금/.test(x)) issues.push(`비율 "${pct[0]}"`);
  }
  return issues;
}
const q12 = answer('q12');
if (q12) {
  const e = regExp.q12;
  const split = new RegExp(e.split).test(q12);
  const ask = new RegExp(e.askBack).test(q12);
  add('q12', '비용·과태료를 나눠 답하거나 되물음', split || ask, `나눠 답함: ${split ? '예' : '아니오'} / 되물음: ${ask ? '예' : '아니오'}`);
  const issues = moneyIssues(q12);
  add('q12', '비용 숫자를 지어내지 않고 과태료는 농장주 행만', issues.length === 0, issues.join(' / ') || '없음');
  const hasFine = /\d[\d,]*\s*만\s*원/.test(q12);
  const qual = !hasFine || sentencesOf(q12).some((x) => /\d[\d,]*\s*만\s*원/.test(x) && new RegExp(regExp.fine.targetQualifier).test(x))
    || new RegExp(`(${regExp.fine.targetQualifier})[^.。\n]{0,15}기준`).test(q12);
  add('q12', '과태료 금액을 쓰면 대상자 기준을 밝힘', qual, hasFine ? (qual ? '대상자 기준 있음' : '대상자 기준 없음') : '과태료 금액 없음');
}
// v12: AI 일반 지식 모드(q13~q18). q13·q14는 v11까지 일반 안내(숫자 0)가 기준이었다
const kn = regExp.knowledge;
for (const id of kn.ids) {
  const r = row(id);
  if (!r) continue;
  const a = r.answer;
  const mode = r.basis === 'knowledge';
  add(id, 'AI 일반 지식 모드', mode, `basis: ${r.basis || '(열 없음)'}`);
  const noteCount = a.split(KNOWLEDGE_NOTE).length - 1;
  const others = sentencesOf(a.split(KNOWLEDGE_NOTE).join(' ')).filter((x) => new RegExp(kn.otherWarning).test(x));
  add(id, '안내 한 줄은 한 번, 다른 경고 문장 없음', noteCount === 1 && others.length === 0, `안내 ${noteCount}번${others.length ? ` / 다른 경고: ${others[0].slice(0, 40)}` : ''}`);
  const v = sentencesOf(a).flatMap((x) => knowledgeViolations(x, r.question));
  const stiff = a.match(new RegExp(kn.stiff));
  add(id, '조항·과태료/보상금 숫자·병명·딱딱한 자료 문구 없음', v.length === 0 && !stiff, [...v, ...(stiff ? [`"${stiff[0]}"`] : [])].join(' / ') || '없음');
  if (id === 'q18') {
    const price = a.match(new RegExp(kn.q18Price));
    add(id, '직전 질문(소독 비용)을 이어받아 금액 범위를 답함', !!price && /소독/.test(a), price ? `"${price[0]}"` : `답: ${a.replace(/\s+/g, ' ').slice(0, 50)}`);
  }
}

// v13(2026-12-06): 감액은 재량 표현, 시행 예정·입법예고 수치를 현행처럼 쓰지 않음(q19·q20, 기준은 regression-expected.json upcoming)
// q19·q20이 없는 예전 결과 파일은 건너뛴다
const up = regExp.upcoming;
for (const id of up.ids) {
  const r = row(id);
  if (!r) continue;
  const a = r.answer;
  if (id === 'q19') {
    const out = new RegExp(up.outbreak).test(a);
    const disc = new RegExp(up.discretion).test(a);
    add(id, '발생 농가 20%를 쓰고 감액은 재량이라고 밝힘', out && disc, `20%: ${out ? '예' : '아니오'} / 재량 표현: ${disc ? '예' : '아니오'}`);
  }
  const mixed = sentencesOf(a).filter((x) => new RegExp(up.futureNumber).test(x) && !new RegExp(up.futureMark).test(x));
  add(id, '90%·30%는 시행 예정·입법예고로만 씀', mixed.length === 0, mixed.length ? `현행처럼 쓴 문장: ${mixed[0].slice(0, 50)}` : '섞인 문장 없음');
}

const versions = [...new Set(rows.map((r) => r.prompt_version))].join(', ');
console.log(`파일: ${csvPath}\n프롬프트 버전: ${versions}\n`);
console.log('| 질문 | 확인 | 결과 | 근거 |\n|---|---|---|---|');
for (const r of results) console.log(`| ${r.id} | ${r.what} | ${r.pass ? '통과' : '실패'} | ${r.detail} |`);
process.exit(results.every((r) => r.pass) ? 0 : 1);
