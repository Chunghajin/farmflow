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
import { readFileSync } from 'fs';
import { CHECK_TASKS, byPenaltyPriority } from '../supabase/functions/_shared/checklist.ts';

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

const versions = [...new Set(rows.map((r) => r.prompt_version))].join(', ');
console.log(`파일: ${csvPath}\n프롬프트 버전: ${versions}\n`);
console.log('| 질문 | 확인 | 결과 | 근거 |\n|---|---|---|---|');
for (const r of results) console.log(`| ${r.id} | ${r.what} | ${r.pass ? '통과' : '실패'} | ${r.detail} |`);
process.exit(results.every((r) => r.pass) ? 0 : 1);
