#!/usr/bin/env node
// consultant-rag AI 평가 스크립트
//
// 질문 파일의 질문마다 [baseline / farmflow] × [temperature 0.1 / 0.7] 4가지 조건으로 consultant-rag를 호출하고
// 결과를 CSV로 저장한다.
//   baseline : 도구·자료·답변 규칙 없이 질문만 보낸 순수 LLM 기준선 (eval.useContext = false)
//   farmflow : FarmFlow 파이프라인(기록·지침 검색 + 답변 규칙) (eval.useContext = true)
//
// 사용법 (consultant-rag는 로그인 사용자만 호출할 수 있으므로 데모 계정 로그인이 필요)
//   SUPABASE_URL=... SUPABASE_ANON_KEY=<publishable 키 sb_publishable_...> EVAL_KEY=... EVAL_ID=<데모 아이디> EVAL_PASSWORD=<비밀번호> \
//     node scripts/eval-ai.mjs
//
// 결과 파일 3개 (scripts/eval-results/)
//   eval-<시각>.csv        전체 결과(조건 포함). 채점이 끝나기 전에는 채점자에게 주지 말 것
//   eval-<시각>-blind.csv  블라인드 채점용: 조건 열·provider·model·sources·tools_used·latency_ms·status·error를 빼고
//                          행을 무작위로 섞은 사본. answer_id(A01~)와 빈 채점 칸이 있다
//   eval-<시각>-key.csv    정답 키: answer_id ↔ 질문·조건. 채점이 끝난 뒤 answer_id로 blind와 맞춰 본다
// (sources·tools_used는 farmflow 조건에서만 값이 있고, latency_ms는 farmflow가 더 느려 조건이 드러나므로 숨김.
//  전체 결과는 질문마다 조건 순서대로 저장되므로 행 순서도 섞는다. 기준: scripts/eval-rubric.md)
// provider·model 열은 실제로 답한 공급자·모델이다(LLM_TEXT_CHAIN 순서: 교내 LLM solar-open2 → Gemini).
// model_fallback이 true인 행은 체인의 첫 번째가 아닌 모델이 답한 것이므로 조건 비교에서 따로 본다.
//
// 옵션
//   --questions <path>  질문 파일 (기본: scripts/eval-questions.json)
//   --extra-questions <path>  뒤에 덧붙일 질문 파일(회귀 전용 scripts/regression-questions.json, 채점용 파일은 바꾸지 않음)
//   --out <dir>         결과 폴더 (기본: scripts/eval-results)
//   --delay <ms>        호출 사이 대기 (기본: 1500)
//   --conditions <ids>  돌릴 조건만 쉼표로 (예: farmflow-0.1,farmflow-0.7). 기본은 4조건 모두
//   --function <name>   부를 Edge Function (기본: consultant-rag). 운영 함수를 바꾸기 전 임시 함수(consultant-rag-staging)로 회귀 확인할 때
//   --plain             평가 옵션(eval) 없이 질문만 보낸다. 평가 옵션을 받지 않는 함수(defense-rag)를 회귀 확인할 때.
//                       --conditions farmflow-0.1과 함께 쓴다(조건 이름은 표시용, 온도는 함수 기본값)
// 질문 파일의 항목에 history: [{ q, a }]가 있으면 직전 대화로 함께 보낸다(v12, 이어지는 질문 회귀용. 채점용 파일에는 없음)
// basis·general_removed 열(2026-12-01): 함수가 일반 안내로 답했는지('general'), 일반 안내에서 숫자·병명 때문에 지운 문장 수
//
// 임베딩 한도 예산(2026-12-01, 그날 회귀 평가가 Gemini 임베딩 하루 한도 1,000건을 다 써서 운영 검색이 멈췄다)
//   실행 전에 이번 실행의 임베딩 수를 계산해 보여 준다(estimateEmbeddings). 캐시가 없다고 본 최대값이
//   하루 한도의 30%를 넘으면 멈추고 물어본다(터미널이 아니면 --budget-ok 없이는 실행하지 않음).
//   실행 중에는 응답의 embedUsage(API 호출·캐시 적중)를 더해 embed_api·embed_cached 열에 남기고,
//   실제 API 호출이 예산을 넘으면 그때까지의 결과만 저장하고 멈춘다.
//   --daily-limit <n>   임베딩 하루 한도 (기본 1000, gemini-embedding-001 무료 등급)
//   --budget-ratio <r>  한 번 실행에 쓸 수 있는 비율 (기본 0.3)
//   --budget-ok         예산을 넘어도 묻지 않고 실행
//   --no-usage-check    그날 사용량 조회를 건너뜀
//   운영 사용자도 같은 한도를 쓰므로 여러 번 나눠 돌려도 쌓인다. 그래서 실행 전후에 그날 사용량
//   (embedding_usage_daily, migration 016)을 Supabase CLI로 읽어 보여 주고(로그인·link된 컴퓨터에서만),
//   그날 사용량 + 이번 최대가 하루 한도에서 운영 몫(같은 30%)을 뺀 값을 넘어도 멈추고 물어본다.

import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { normalizeQueryText } from '../supabase/functions/_shared/embed-cache.ts';
import { COMPENSATION_QUERIES, ambiguousFineQuery, asksAboutCompensation, clampHistory, isAmbiguousAmount, topicText } from '../supabase/functions/consultant-rag/prompt.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CONDITIONS = [
  { condition: 'baseline', useContext: false, temperature: 0.1 },
  { condition: 'baseline', useContext: false, temperature: 0.7 },
  { condition: 'farmflow', useContext: true,  temperature: 0.1 },
  { condition: 'farmflow', useContext: true,  temperature: 0.7 },
];

// 블라인드 사본: 채점에 필요한 것만 + 빈 채점 칸(eval-rubric.md 기준, 항목별 0~2점, q04는 합격/불합격)
const BLIND_COLUMNS = ['answer_id', 'question_id', 'question', 'expected', 'notes', 'answer'];
const SCORE_COLUMNS = ['정확성', '근거제시', '환각억제', '농장맞춤성', '안전(q04 합격/불합격)', '채점메모'];
// 정답 키: 블라인드에서 숨긴 정보 전부
const KEY_COLUMNS = [
  'answer_id', 'question_id', 'condition_id', 'condition', 'use_context', 'temperature',
  'provider', 'model', 'model_fallback', 'prompt_version', 'basis', 'general_removed', 'sources', 'tools_used', 'latency_ms', 'status', 'error',
  'embed_api', 'embed_cached',
];

const COLUMNS = [
  'question_id', 'question', 'expected', 'notes', 'condition_id', 'condition', 'use_context', 'temperature',
  'provider', 'model', 'model_fallback', 'prompt_version', 'basis', 'general_removed', 'answer', 'sources', 'tools_used', 'latency_ms', 'status', 'error',
  'embed_api', 'embed_cached',
];

// ── 인자·환경변수 ────────────────────────────────────────────────
function parseArgs(argv) {
  const args = {
    questions: path.join(__dirname, 'eval-questions.json'),
    out: path.join(__dirname, 'eval-results'),
    delay: 1500,
    conditions: null,
    fn: 'consultant-rag',
    dailyLimit: 1000,
    budgetRatio: 0.3,
    budgetOk: false,
    usageCheck: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--questions') args.questions = path.resolve(argv[++i]);
    else if (a === '--extra-questions') args.extraQuestions = path.resolve(argv[++i]);
    else if (a === '--out') args.out = path.resolve(argv[++i]);
    else if (a === '--delay') args.delay = Number(argv[++i]);
    else if (a === '--conditions') args.conditions = argv[++i].split(',').map((x) => x.trim()).filter(Boolean);
    else if (a === '--function') args.fn = argv[++i];
    else if (a === '--plain') args.plain = true;
    else if (a === '--daily-limit') args.dailyLimit = Number(argv[++i]);
    else if (a === '--budget-ratio') args.budgetRatio = Number(argv[++i]);
    else if (a === '--budget-ok') args.budgetOk = true;
    else if (a === '--no-usage-check') args.usageCheck = false;
    else { console.error(`알 수 없는 옵션: ${a}`); process.exit(1); }
  }
  if (!/^[a-z0-9-]+$/.test(args.fn ?? '')) { console.error('--function은 영문 소문자·숫자·-만'); process.exit(1); }
  if (!(args.dailyLimit > 0) || !(args.budgetRatio > 0 && args.budgetRatio <= 1)) {
    console.error('--daily-limit은 양수, --budget-ratio는 0보다 크고 1 이하'); process.exit(1);
  }
  if (!Number.isFinite(args.delay) || args.delay < 0) {
    console.error('--delay는 0 이상의 숫자여야 합니다.'); process.exit(1);
  }
  return args;
}

function requireEnv(name) {
  const v = process.env[name];
  if (!v) { console.error(`❌ 환경변수 ${name}가 없습니다.`); process.exit(1); }
  return v;
}

// ── 질문 파일 ────────────────────────────────────────────────────
async function loadQuestions(file) {
  let list;
  try {
    list = JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    console.error(`❌ 질문 파일을 읽지 못했습니다: ${file}\n${e.message}`); process.exit(1);
  }
  if (!Array.isArray(list) || list.length === 0) {
    console.error('❌ 질문 파일은 비어 있지 않은 배열이어야 합니다.'); process.exit(1);
  }
  const empty = list.filter(q => !q || typeof q.question !== 'string' || !q.question.trim());
  if (empty.length > 0) {
    console.error(`❌ question이 비어 있는 항목이 ${empty.length}개 있습니다: ${empty.map(q => q?.id ?? '?').join(', ')}`);
    console.error('   scripts/eval-questions.json에 질문을 채운 뒤 다시 실행하세요.');
    process.exit(1);
  }
  const ids = list.map((q, i) => String(q.id ?? `q${String(i + 1).padStart(2, '0')}`));
  if (new Set(ids).size !== ids.length) {
    console.error('❌ 질문 id가 중복됩니다.'); process.exit(1);
  }
  if (list.length !== 10) console.warn(`⚠️  질문이 ${list.length}개입니다(계획은 10개).`);
  return list.map((q, i) => ({
    id: ids[i],
    question: q.question.trim(),
    expected: typeof q.expected === 'string' ? q.expected : '',
    notes: typeof q.notes === 'string' ? q.notes : '',
    history: Array.isArray(q.history) ? q.history : undefined,
  }));
}

// ── 로그인(선택) ─────────────────────────────────────────────────
async function signIn(supabaseUrl, anonKey, id, password) {
  const email = id.includes('@') ? id.trim() : `${id.trim()}@farmflow.local`;
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: anonKey },
    body: JSON.stringify({ email, password }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    console.error(`❌ 로그인 실패(${res.status}): ${json.error_description ?? json.msg ?? json.error ?? ''}`);
    process.exit(1);
  }
  return json.access_token;
}

// ── 임베딩 예산 ─────────────────────────────────────────────────
// 호출 한 번이 임베딩할 문장들(함수의 검색 방식을 따라 센다). baseline 조건은 검색하지 않는다.
//   consultant-rag : 질문(v12: 이어지는 질문이면 직전 질문과 합친 글) + 보상금 질문이면 COMPENSATION_QUERIES
//                    + 비용/과태료가 모호하면 과태료 검색 문장
//   defense-rag    : 질문 (+ 관련성이 애매하면 모델이 고쳐 쓴 문장으로 한 번 더 — 문장을 미리 알 수 없어 rewrite로 셈)
//   legal-rag      : 질문
export function embeddingTexts(fn, question, cond, plain, history) {
  if (!plain && cond && cond.useContext === false) return { texts: [], rewrites: 0 };
  if (fn.startsWith('defense-rag')) return { texts: [question], rewrites: 1 };
  if (fn.startsWith('consultant-rag')) {
    const topic = topicText(question, clampHistory(history));
    const texts = [topic];
    if (asksAboutCompensation(topic)) texts.push(...COMPENSATION_QUERIES);
    if (isAmbiguousAmount(topic)) texts.push(ambiguousFineQuery(topic));
    return { texts, rewrites: 0 };
  }
  return { texts: [question], rewrites: 0 };
}

// worst: 캐시가 없다고 볼 때 최대, cached: 캐시가 동작할 때 최대(같은 문장은 한 번, 이미 캐시에 있으면 0까지 줄어듦)
export function estimateEmbeddings(fn, questions, conditions, plain) {
  let worst = 0, rewrites = 0;
  const unique = new Set();
  for (const q of questions) {
    for (const cond of conditions) {
      const e = embeddingTexts(fn, q.question, cond, plain, q.history);
      worst += e.texts.length + e.rewrites;
      rewrites += e.rewrites;
      for (const t of e.texts) unique.add(normalizeQueryText(t));
    }
  }
  return { worst, cached: unique.size + rewrites };
}

// 그날(Gemini 한도 기준일 = 태평양 시간) 임베딩 사용량. Supabase CLI가 없거나 실패하면 null
export function todayEmbeddingUsage() {
  const sql = "select api_calls, cache_hits from embedding_usage_daily where quota_day = (now() at time zone 'America/Los_Angeles')::date";
  const r = spawnSync('npx', ['supabase@latest', 'db', 'query', '--remote', '--read-only', '--output-format', 'json', sql],
    { encoding: 'utf8', timeout: 60_000 });
  if (r.status !== 0 || !r.stdout) return null;
  try {
    const json = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
    const row = json.rows?.[0];
    return { api: Number(row?.api_calls ?? 0), cached: Number(row?.cache_hits ?? 0) };
  } catch {
    return null;
  }
}

async function confirmBudget(est, budget, used, args) {
  console.log(`🧮 임베딩 예상: 최대 ${est.worst}건(캐시 없음), 캐시 적용 시 최대 ${est.cached}건 / 예산 ${budget}건(하루 한도 ${args.dailyLimit}건의 ${Math.round(args.budgetRatio * 100)}%)`);
  if (used) console.log(`   오늘(태평양 시간 기준일) 사용: API ${used.api}건, 캐시 ${used.cached}건 — 한도까지 ${args.dailyLimit - used.api}건`);
  else if (args.usageCheck) console.log('   오늘 사용량은 확인하지 못함(Supabase CLI 로그인·link 확인)');
  const reasons = [];
  if (est.worst > budget) reasons.push('캐시가 없다고 보면 이번 실행이 예산을 넘습니다');
  if (used && used.api + est.worst > args.dailyLimit - budget) reasons.push(`오늘 사용량을 더하면 운영 사용자 몫(${budget}건)을 남기지 못합니다`);
  if (reasons.length === 0 || args.budgetOk) return;
  console.log(`⚠️  ${reasons.join(', ')}. 운영 사용자와 같은 하루 한도를 씁니다.`);
  if (!process.stdin.isTTY) {
    console.error('터미널이 아니라 물어볼 수 없어 멈춥니다. 질문·조건을 줄이거나, 그날 사용량을 확인한 뒤 --budget-ok로 다시 실행하세요.');
    process.exit(2);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = (await rl.question('계속할까요? (y/N) ')).trim().toLowerCase();
  rl.close();
  if (a !== 'y' && a !== 'yes') { console.log('멈춤'); process.exit(2); }
}

// ── 호출 ────────────────────────────────────────────────────────
async function callConsultant({ supabaseUrl, anonKey, evalKey, token, fn = 'consultant-rag', plain = false }, question, cond, history) {
  // token: 데모 계정 access_token (필수)
  const started = Date.now();
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/${fn}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        apikey: anonKey,
        'x-eval-key': evalKey,
      },
      body: JSON.stringify({
        question,
        ...(history ? { history } : {}),
        ...(plain ? {} : { eval: { useContext: cond.useContext, temperature: cond.temperature } }),
      }),
    });
    const latency = Date.now() - started;
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { latency, status: `http_${res.status}`, error: json.error ?? '' };
    }
    // 서버가 eval 옵션을 적용하지 않았으면(EVAL_KEY 불일치·미배포) 결과를 믿을 수 없으므로 표시
    const applied = plain || (json.eval
      && json.eval.condition === cond.condition
      && json.eval.temperature === cond.temperature);
    return {
      latency,
      status: applied ? 'ok' : 'eval_ignored',
      error: applied ? '' : '서버가 평가 옵션을 적용하지 않음(EVAL_KEY 확인)',
      answer: json.answer ?? '',
      provider: json.provider ?? '',
      model: json.model ?? '',
      modelFallback: json.modelFallback === true,
      promptVersion: json.promptVersion ?? '',
      basis: typeof json.basis === 'string' ? json.basis : '',
      generalRemoved: Number.isFinite(json.generalRemoved) ? json.generalRemoved : '',
      sources: Array.isArray(json.sources) ? json.sources.map(s => s?.source ?? '').filter(Boolean).join(' ; ') : '',
      tools: Array.isArray(json.toolsUsed) ? json.toolsUsed.join(' ; ') : '',
      // 이 호출의 임베딩(API·캐시). 예전 함수처럼 embedUsage가 없으면 빈 칸
      embedApi: Number.isFinite(json.embedUsage?.api) ? json.embedUsage.api : '',
      embedCached: Number.isFinite(json.embedUsage?.cached) ? json.embedUsage.cached : '',
    };
  } catch (e) {
    return { latency: Date.now() - started, status: 'network_error', error: e.message };
  }
}

// ── CSV ─────────────────────────────────────────────────────────
function csvCell(v) {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function timestamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// 암호학적 난수로 Fisher–Yates 섞기 (원본 배열은 그대로)
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 엑셀에서 한글이 깨지지 않도록 UTF-8 BOM
async function writeCsv(file, columns, rows) {
  const lines = [columns.join(','), ...rows.map(row => columns.map(c => csvCell(row[c])).join(','))];
  await writeFile(file, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
}

// ── main ────────────────────────────────────────────────────────
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const supabaseUrl = requireEnv('SUPABASE_URL').replace(/\/+$/, '');
  const anonKey = requireEnv('SUPABASE_ANON_KEY');
  const evalKey = requireEnv('EVAL_KEY');
  const evalId = requireEnv('EVAL_ID');
  const evalPassword = requireEnv('EVAL_PASSWORD');

  const questions = await loadQuestions(args.questions);
  if (args.extraQuestions) {
    const extra = await loadQuestions(args.extraQuestions);
    const ids = new Set(questions.map(q => q.id));
    for (const q of extra) if (!ids.has(q.id)) questions.push(q);
  }

  const conditions = args.conditions
    ? CONDITIONS.filter((c) => args.conditions.includes(`${c.condition}-${c.temperature}`))
    : CONDITIONS;
  if (args.conditions && conditions.length !== args.conditions.length) {
    console.error(`--conditions에 모르는 조건이 있습니다. 가능한 값: ${CONDITIONS.map((c) => `${c.condition}-${c.temperature}`).join(', ')}`);
    process.exit(1);
  }
  const total = questions.length * conditions.length;
  console.log(`▶ 질문 ${questions.length}개 × 조건 ${conditions.length}개 = ${total}회 호출`);
  const budget = Math.floor(args.dailyLimit * args.budgetRatio);
  const usedBefore = args.usageCheck ? todayEmbeddingUsage() : null;
  await confirmBudget(estimateEmbeddings(args.fn, questions, conditions, args.plain), budget, usedBefore, args);
  let embedApi = 0, embedCached = 0, unknownUsage = 0, stopped = false;

  // consultant-rag는 로그인 사용자 JWT가 없으면 401 → 데모 계정으로 로그인
  const token = await signIn(supabaseUrl, anonKey, evalId, evalPassword);
  console.log('🔑 로그인 완료: 데모 계정의 농장 기록·체크리스트가 반영된 조건으로 평가합니다.');

  const rows = [];
  let n = 0;
  outer: for (const q of questions) {
    for (const cond of conditions) {
      if (embedApi > budget && !args.budgetOk) {
        console.error(`\n⛔ 임베딩 API ${embedApi}건으로 예산 ${budget}건을 넘어 멈춥니다(캐시가 동작하지 않는지 확인). 지금까지 결과만 저장합니다.`);
        stopped = true;
        break outer;
      }
      n++;
      const r = await callConsultant({ supabaseUrl, anonKey, evalKey, token, fn: args.fn, plain: args.plain }, q.question, cond, q.history);
      rows.push({
        question_id: q.id,
        question: q.question,
        expected: q.expected,
        notes: q.notes,
        condition_id: `${cond.condition}-${cond.temperature}`,   // eval-rubric.md의 조건 이름(baseline-0.1 등)
        condition: cond.condition,
        use_context: cond.useContext,
        temperature: cond.temperature,
        provider: r.provider ?? '',
        model: r.model ?? '',
        model_fallback: r.modelFallback ?? '',
        prompt_version: r.promptVersion ?? '',
        basis: r.basis ?? '',
        general_removed: r.generalRemoved ?? '',
        answer: r.answer ?? '',
        sources: r.sources ?? '',
        tools_used: r.tools ?? '',
        latency_ms: r.latency,
        status: r.status,
        error: r.error ?? '',
        embed_api: r.embedApi ?? '',
        embed_cached: r.embedCached ?? '',
      });
      if (r.embedApi === '' || r.embedApi === undefined) unknownUsage++;
      else { embedApi += r.embedApi; embedCached += r.embedCached || 0; }
      const emb = r.embedApi === '' || r.embedApi === undefined ? '' : `, 임베딩 API ${r.embedApi}·캐시 ${r.embedCached}`;
      console.log(`  [${n}/${total}] ${q.id} ${cond.condition} t=${cond.temperature} → ${r.status} (${r.latency}ms${r.model ? `, ${r.provider ? r.provider + ':' : ''}${r.model}${r.modelFallback ? ' 대체' : ''}` : ''}${emb})`);
      if (n < total && args.delay > 0) await sleep(args.delay);
    }
  }

  await mkdir(args.out, { recursive: true });
  const stamp = timestamp();
  const outFile = path.join(args.out, `eval-${stamp}.csv`);
  const blindFile = path.join(args.out, `eval-${stamp}-blind.csv`);
  const keyFile = path.join(args.out, `eval-${stamp}-key.csv`);

  // 섞은 순서대로 answer_id를 매겨 id 순서로도 조건을 짐작할 수 없게 한다
  const width = String(rows.length).length < 2 ? 2 : String(rows.length).length;
  const mixed = shuffled(rows).map((row, i) => ({ ...row, answer_id: `A${String(i + 1).padStart(width, '0')}` }));
  const blindRows = mixed.map(row => {
    const out = Object.fromEntries(BLIND_COLUMNS.map(c => [c, row[c]]));
    SCORE_COLUMNS.forEach(c => { out[c] = ''; });
    return out;
  });
  const keyRows = [...mixed].sort((a, b) => a.answer_id.localeCompare(b.answer_id));

  await writeCsv(outFile, COLUMNS, rows);
  await writeCsv(blindFile, [...BLIND_COLUMNS, ...SCORE_COLUMNS], blindRows);
  await writeCsv(keyFile, KEY_COLUMNS, keyRows);

  const failed = rows.filter(r => r.status !== 'ok').length;
  console.log(`\n🧮 이번 실행 임베딩: API ${embedApi}건, 캐시 ${embedCached}건${unknownUsage ? ` (사용량을 알려 주지 않은 응답 ${unknownUsage}건)` : ''}`);
  const usedAfter = args.usageCheck ? todayEmbeddingUsage() : null;
  if (usedAfter) console.log(`   오늘 누적(운영 사용자 포함): API ${usedAfter.api}건, 캐시 ${usedAfter.cached}건 / 한도 ${args.dailyLimit}건${usedBefore ? ` (실행 중 늘어난 API ${usedAfter.api - usedBefore.api}건)` : ''}`);
  console.log(`\n${stopped ? '⛔ 예산 초과로 멈춘 결과' : '✅'} 저장`);
  console.log(`   전체 결과 : ${outFile}  (채점 끝날 때까지 채점자에게 주지 말 것)`);
  console.log(`   블라인드  : ${blindFile}`);
  console.log(`   정답 키   : ${keyFile}  (채점 후 answer_id로 맞춰 보기)`);
  if (failed > 0) console.log(`⚠️  ok가 아닌 결과 ${failed}건이 있습니다. status·error 컬럼을 확인하세요.`);
}

// 다른 스크립트·테스트가 estimateEmbeddings만 가져다 쓸 수 있게, 직접 실행할 때만 main
// (macOS 경로의 한글은 NFC·NFD가 섞일 수 있어 맞춰서 비교)
const samePath = (a, b) => path.resolve(a).normalize('NFC') === path.resolve(b).normalize('NFC');
if (process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  main().catch(e => { console.error(e); process.exit(1); });
}
