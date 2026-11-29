// 법령·방역 지침 문서를 청크로 나눠 임베딩한 뒤 legal_docs(source, chunk, embedding)에 넣는다.
// legal-rag, defense-rag, consultant-rag가 search_legal_docs RPC로 이 테이블을 검색한다.
//
// 사용법
//   SUPABASE_URL=https://<project-ref>.supabase.co \
//   SUPABASE_SERVICE_KEY=<secret 키(sb_secret_...) 또는 legacy service_role 키> \
//   GEMINI_KEY=<Gemini API 키> \
//   node scripts/ingest-legal.mjs [옵션] <파일> [<파일> ...]
//
//   지원 형식: .pdf, .docx, .txt, .md   (HWP는 한글 프로그램에서 PDF로 저장한 뒤 넣는다)
//
// 옵션
//   --title "문서 제목"   source에 남길 제목. 파일을 하나만 넣을 때만 쓸 수 있다.
//                        안 주면 --sections 설정의 title → PDF 메타데이터 제목 → 파일명 순으로 정한다.
//                        source는 앱의 "참고한 지침"과 AI 답변의 출처 표시에 그대로 보인다.
//   --sections <json>    문서별로 넣을 장·절을 고른다 (예: scripts/sop-sections.json).
//                        파일명이 설정의 file과 같은 문서만 적용되고, 설정에 없는 파일은 전체를 넣는다.
//   --batch-size <n>     임베딩 묶음 크기 (기본 20, 최대 100). batchEmbedContents 한 번에 보내는 청크 수.
//   --tpm <n>            분당 임베딩 토큰 예산 (기본 24000). 최근 60초에 보낸 토큰이 이 값을 넘지 않게 기다린다.
//   --rpm <n>            분당 임베딩 요청 예산 (기본 90). 청크 하나를 요청 하나로 센다(보수적으로).
//   --append             새 청크만 추가하고, 이번 결과에 없는 기존 청크(같은 source)를 지우지 않는다.
//   --dry-run            텍스트 추출·청크 나누기까지만 하고 결과를 보여 준다. 키가 없어도 되고 DB·Gemini를 부르지 않는다.
//   --by-line            줄을 자르지 않고 줄 단위로 500자까지 묶는다(txt·md 전용, 겹침 없음). 한 줄이 한 항목인 문서용:
//                        과태료 부과기준처럼 "위반행위 — 대상자: 1회 …만원"을 한 줄로 정리한 표, 조·항이 한 줄인 법 조문.
//                        글자 수로 자르면 한 행의 금액이 위반행위와 다른 청크로 갈라진다(2026-11-29).
//
// 저장 방식 (중간에 실패해도 이어서 넣기)
//   1. 같은 source로 이미 DB에 있는 청크를 읽는다.
//   2. 이번 청크 중 DB에 없는 것만 묶음으로 임베딩하고, 묶음마다 바로 저장한다.
//   3. (기본) 이번 결과에 없는 예전 청크와 중복 청크를 지운다. → 다시 실행해도 결과가 같다.
//   임베딩 한도(429) 등으로 중간에 멈추면, 같은 명령을 다시 실행하면 저장된 청크는 건너뛰고 나머지만 넣는다.
//
// 임베딩 한도 (AI Studio 무료 등급, gemini-embedding-001, 2026-11-28): 분당 100건, 분당 토큰 30K, 하루 1,000건
//   500자 청크는 약 320~390토큰이다(한국어 약 1.3~1.6자당 1토큰). 예전 기본값(50개 묶음, 1초 간격)은 두 번째 묶음에서
//   분당 30K를 넘었다. 그래서 묶음을 20개(약 7.7K 토큰)로 줄이고, 최근 60초 동안 보낸 토큰·요청을 세어
//   예산(30K·100의 80~90%)을 넘기 전에 기다린다. 토큰은 글자 수 ÷ 1.3으로 넉넉하게 어림한다.
//   하루 1,000건은 청크 수로 센다고 보고, 넣을 청크가 900개를 넘으면 미리 알린다(다음 날 같은 명령으로 이어서 넣으면 된다).
//
// 예)
//   node scripts/ingest-legal.mjs --dry-run --sections scripts/sop-sections.json ../sop-docs/*
//   node scripts/ingest-legal.mjs --title "아프리카돼지열병 긴급행동지침(SOP)" ~/Downloads/ASF_SOP.pdf
import mammoth from 'mammoth';
import { createClient } from '@supabase/supabase-js';
import { readFileSync, existsSync } from 'fs';
import { basename, extname, resolve } from 'path';
import { fileURLToPath } from 'url';

// ── 설정 ─────────────────────────────────────────────────────────
// 청크·임베딩 방식은 Edge Function의 질의 임베딩(embedQuery)과 맞춰야 검색이 된다.
export const CHUNK_SIZE = 500;   // 글자 수 (절 이름 머리표 제외)
const CHUNK_OVERLAP     = 50;    // 앞 청크 끝부분 중복 (문맥 연결용)
const MIN_CHUNK         = 50;    // 이보다 짧은 조각은 버림
const EMBED_MODEL       = 'gemini-embedding-001';
const EMBED_DIM         = 768;   // legal_docs.embedding vector(768)
const DEFAULT_BATCH     = 20;    // 약 7.7K 토큰 (분당 토큰 30K 안에서 분당 3묶음)
const MAX_BATCH         = 100;   // batchEmbedContents 한 요청의 최대 개수
const BATCH_DELAY_MS    = 1000;  // 묶음 사이 최소 간격
export const EMBED_LIMITS = { tokensPerMinute: 30_000, requestsPerMinute: 100, requestsPerDay: 1_000 };   // 무료 등급
const DEFAULT_TPM       = 24_000;   // 분당 토큰 예산 (한도의 80%)
const DEFAULT_RPM       = 90;       // 분당 요청 예산 (한도의 90%)
const CHARS_PER_TOKEN   = 1.3;      // 토큰 어림 (실측 1.58자/토큰보다 보수적으로)
const MAX_RETRIES       = 6;

// ── 인자 파싱 ────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = { title: null, sections: null, batchSize: DEFAULT_BATCH, tpm: DEFAULT_TPM, rpm: DEFAULT_RPM, append: false, dryRun: false, byLine: false, files: [] };
  const takeValue = (i, name) => {
    const v = argv[i + 1];
    if (!v || v.startsWith('--')) fail(`${name} 뒤에 값을 적어 주세요.`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--title') opts.title = takeValue(i++, '--title');
    else if (a.startsWith('--title=')) opts.title = a.slice('--title='.length);
    else if (a === '--sections') opts.sections = takeValue(i++, '--sections');
    else if (a === '--batch-size') opts.batchSize = Number(takeValue(i++, '--batch-size'));
    else if (a === '--tpm') opts.tpm = Number(takeValue(i++, '--tpm'));
    else if (a === '--rpm') opts.rpm = Number(takeValue(i++, '--rpm'));
    else if (a === '--append') opts.append = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--by-line') opts.byLine = true;
    else if (a === '-h' || a === '--help') { printUsage(); process.exit(0); }
    else if (a.startsWith('--')) fail(`알 수 없는 옵션: ${a}`);
    else opts.files.push(a);
  }
  if (opts.files.length === 0) { printUsage(); process.exit(1); }
  if (opts.title && opts.files.length > 1) {
    fail('--title은 파일을 하나만 넣을 때 쓸 수 있습니다. 여러 파일은 --sections 설정의 title을 쓰세요.');
  }
  if (!Number.isInteger(opts.tpm) || opts.tpm < 1000) fail('--tpm은 1000 이상 정수여야 합니다.');
  if (!Number.isInteger(opts.rpm) || opts.rpm < 1) fail('--rpm은 1 이상 정수여야 합니다.');
  if (!Number.isInteger(opts.batchSize) || opts.batchSize < 1 || opts.batchSize > MAX_BATCH) {
    fail(`--batch-size는 1~${MAX_BATCH} 사이 정수여야 합니다.`);
  }
  return opts;
}

function printUsage() {
  console.log(`사용법: node scripts/ingest-legal.mjs [--title "문서 제목"] [--sections 설정.json] [--batch-size 20] [--tpm 24000] [--rpm 90] [--append] [--dry-run] <파일> ...
필요한 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, GEMINI_KEY (--dry-run이면 불필요)
지원 형식: .pdf .docx .txt .md`);
}

function fail(msg) {
  console.error(`❌ ${msg}`);
  process.exit(1);
}

// ── 1. PDF 쪽 정리 ───────────────────────────────────────────────
// 제어 문자 제거: NUL(U+0000)은 Postgres가 text·jsonb에 저장하지 못해 "unsupported Unicode escape sequence"로 실패한다.
// 구제역 SOP PDF 추출 결과에 U+0000 36개, U+009F 139개가 있었다(2026-11-28). 탭·줄바꿈은 남긴다.
export const stripControl = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '');
// 줄 단위 기본 정리: 공백 정리, 사용자 정의 영역(PUA, U+E000~F8FF) 문자 제거
// (HWP 글꼴의 글머리표 기호가 이 영역으로 나온다)
const normLine = (l) => stripControl(l).replace(/[-]/g, '').replace(/[ \t ]+/g, ' ').trim();

// 쪽 번호만 있는 줄: "12", "- 12 -", "12 / 300", "⚫ 12"
const PAGE_NUMBER_LINE = /^(?:[-–—]\s*)?\d{1,4}(?:\s*[-–—])?$|^\d{1,4}\s*\/\s*\d{1,4}$|^⚫\s*\d{1,4}$/;
// 목차 점선 줄: "1. 정의 ······· 3" 처럼 점 리더가 이어지는 줄
const TOC_LEADER_LINE = /[·․‥…\.]{5,}\s*\d{0,4}\s*$|·{3,}|…{2,}/;

// 쪽마다 반복되는 머리말·꼬리말(숫자만 다른 줄)을 찾는다.
// 쪽의 앞 3줄·뒤 3줄에서, 숫자를 #로 바꾼 같은 줄이 전체 쪽의 10% 이상(최소 5쪽)에 나오면 머리말로 본다.
const EDGE_LINES = 3;
const edgeKey = (l) => l.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

export function findRepeatedEdgeLines(pages) {
  const count = new Map();
  for (const lines of pages) {
    const edges = new Set([...lines.slice(0, EDGE_LINES), ...lines.slice(-EDGE_LINES)].map(edgeKey).filter(Boolean));
    for (const k of edges) count.set(k, (count.get(k) ?? 0) + 1);
  }
  const threshold = Math.max(5, Math.ceil(pages.length * 0.1));
  return new Set([...count].filter(([, n]) => n >= threshold).map(([k]) => k));
}

// 세로쓰기 글자: 쪽 옆의 장 탭(예: "Ⅲ 미발생시 행동요령")이 한 글자씩 줄로 쪼개져 나온다.
// 한 글자 줄이 2줄 이상 이어지면 세로 글자로 보고 지운다(한 줄짜리는 둔다).
const SINGLE_CHAR_LINE = /^[가-힣A-Za-zⅠ-Ⅻ]$/;

function dropVerticalRuns(lines, stats) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (SINGLE_CHAR_LINE.test(lines[i])) {
      let j = i;
      while (j < lines.length && SINGLE_CHAR_LINE.test(lines[j])) j++;
      if (j - i >= 2) { stats.vertical += j - i; i = j - 1; continue; }
    }
    out.push(lines[i]);
  }
  return out;
}

// 쪽 배열(원문) → 정리된 쪽 배열. 반복 머리말·쪽 번호 줄·목차 점선 줄·세로 글자를 지운다.
export function cleanPdfPages(rawPages) {
  const pages = rawPages.map((p) => p.split('\n').map(normLine).filter(Boolean));
  const repeated = findRepeatedEdgeLines(pages);
  const stats = { header: 0, pageNumber: 0, toc: 0, vertical: 0 };
  const cleaned = pages.map((lines) => dropVerticalRuns(lines.filter((l, i) => {
    const atEdge = i < EDGE_LINES || i >= lines.length - EDGE_LINES;
    if (PAGE_NUMBER_LINE.test(l)) { stats.pageNumber++; return false; }
    if (atEdge && repeated.has(edgeKey(l))) { stats.header++; return false; }
    if (TOC_LEADER_LINE.test(l)) { stats.toc++; return false; }
    return true;
  }), stats).join('\n'));
  return { pages: cleaned, stats, repeated: [...repeated] };
}

// 본문에 찍힌 쪽 번호를 읽는다 (--sections 쪽 번호 오프셋 검증용). 못 읽으면 null.
export function detectPrintedPage(rawPage) {
  const lines = rawPage.split('\n').map(normLine).filter(Boolean);
  for (const l of [lines[0], lines[1], lines[lines.length - 1]].filter(Boolean)) {
    const m = /^(?:[-–—]\s*)?(\d{1,4})(?:\s*[-–—])?$/.exec(l) || /^⚫\s*(\d{1,4})$/.exec(l)
      || /^(\d{1,4})\s*⚫/.exec(l) || /^(\d{1,4})\s+\S.*(?:긴급행동지침|SOP)/.exec(l);
    if (m) return Number(m[1]);
  }
  return null;
}

// ── 2. 파일 → 텍스트 ─────────────────────────────────────────────
async function extractFile(path) {
  const ext = extname(path).toLowerCase();
  const buffer = readFileSync(path);
  switch (ext) {
    case '.pdf': {
      const { getDocumentProxy, extractText, getMeta } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { text } = await extractText(pdf, { mergePages: false });
      let metaTitle = null;
      try {
        const { info } = await getMeta(pdf);
        metaTitle = typeof info?.Title === 'string' ? info.Title : null;
      } catch { /* 메타데이터 없음 */ }
      return { rawPages: text, metaTitle };
    }
    case '.docx': {
      const { value } = await mammoth.extractRawText({ buffer });
      return { text: value, metaTitle: null };
    }
    case '.txt':
    case '.md':
      return { text: buffer.toString('utf8'), metaTitle: null };
    case '.hwp':
    case '.hwpx':
      throw new Error('HWP는 바로 읽을 수 없습니다. 한글 프로그램에서 "PDF로 저장"한 뒤 PDF를 넣어 주세요.');
    default:
      throw new Error(`지원하지 않는 형식입니다: ${ext || '(확장자 없음)'}`);
  }
}

// ── 3. source(문서 제목) 정하기 ──────────────────────────────────
// PDF 메타데이터 제목은 "Microsoft Word - 파일명", "제목 없음", 원본 .hwp 파일명처럼
// 쓸모없는 경우가 많아서 그런 값은 버리고 파일명을 쓴다.
// 한글(HWP)에서 만든 PDF는 제목이 "<5B32...>"처럼 EUC-KR 바이트의 16진수 문자열로 들어 있기도 하다.
function decodeHexTitle(t) {
  const m = /^<([0-9A-Fa-f\s]+)>$/.exec(t.trim());
  if (!m) return t;
  const bytes = Buffer.from(m[1].replace(/\s+/g, ''), 'hex');
  for (const enc of ['utf-8', 'euc-kr']) {
    try { return new TextDecoder(enc, { fatal: true }).decode(bytes); } catch { /* 다음 인코딩 */ }
  }
  return null;
}

function usableMetaTitle(t) {
  if (!t) return null;
  const decoded = decodeHexTitle(t);
  if (!decoded) return null;
  const s = decoded.replace(/^Microsoft Word\s*-\s*/i, '').replace(/\s+/g, ' ').trim();
  if (s.length < 4 || s.length > 200) return null;
  if (/[\u0000-\u001f�]/.test(s)) return null;   // 깨진 문자
  if (/^<.*>$/.test(s)) return null;                   // 디코딩 못 한 16진수
  if (/^(untitled|제목\s*없음|무제|document\d*|문서\d*)$/i.test(s)) return null;
  if (/\.(hwpx?|docx?|pdf|txt)$/i.test(s)) return null;
  return s;
}

function decideSource(path, metaTitle, cliTitle, configTitle) {
  if (cliTitle) return { source: cliTitle.trim(), from: '--title' };
  if (configTitle) return { source: configTitle.trim(), from: '--sections 설정' };
  const meta = usableMetaTitle(metaTitle);
  if (meta) return { source: meta, from: 'PDF 메타데이터' };
  const name = basename(path, extname(path)).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { source: name, from: '파일명' };
}

// ── 4. --sections: 장·절 고르기 ──────────────────────────────────
// 설정 형식 (scripts/sop-sections.json):
//   { "documents": [ { "file": "파일명.pdf", "title": "...", "pageOffset": 6,
//                      "sections": [ { "name": "제3장 1. 평시 표준행동요령", "from": 45, "include": true, "note": "..." }, ... ] } ] }
//   - from은 목차에 적힌(본문에 인쇄된) 쪽 번호. PDF 쪽 = from + pageOffset.
//   - 각 절은 다음 절의 from 직전까지. 마지막 절은 문서 끝까지.
//   - 포함한 절의 다음 절이 제외면, 경계 쪽(다음 절 시작 쪽)까지 포함한다.
//     목차는 쪽 단위라 절이 쪽 중간에서 끝나는 경우 포함한 절의 끝부분을 잃지 않기 위함.
//   - sections가 없는 항목은 title만 쓰고 문서 전체를 넣는다.
const nfc = (s) => s.normalize('NFC');

export function loadSectionsConfig(path) {
  const cfg = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(cfg.documents)) throw new Error(`${path}: documents 배열이 없습니다.`);
  for (const d of cfg.documents) {
    if (!d.file) throw new Error(`${path}: file이 없는 항목이 있습니다.`);
    if (d.sections) {
      if (!Number.isInteger(d.pageOffset)) throw new Error(`${d.file}: pageOffset(정수)이 필요합니다.`);
      let prev = -Infinity;
      for (const s of d.sections) {
        if (!s.name || !Number.isInteger(s.from)) throw new Error(`${d.file}: 절마다 name과 from(정수)이 필요합니다.`);
        if (s.from < prev) throw new Error(`${d.file}: "${s.name}"의 from(${s.from})이 앞 절보다 작습니다. 목차 순서대로 적어 주세요.`);
        prev = s.from;
      }
    }
  }
  return cfg;
}

export function findDocConfig(cfg, path) {
  const name = nfc(basename(path));
  return cfg?.documents.find((d) => nfc(d.file) === name) ?? null;
}

// 절마다 PDF 쪽 범위(0부터 시작하는 index, 끝 포함)를 계산한다.
export function sectionPageRanges(doc, totalPages) {
  const lastPrinted = totalPages - doc.pageOffset;
  return doc.sections.map((s, i) => {
    const next = doc.sections[i + 1];
    let to = next ? next.from - 1 : lastPrinted;
    if (s.include && next && !next.include) to = Math.max(to, next.from);   // 경계 쪽 포함
    to = Math.max(to, s.from - 1);                                          // 같은 쪽에서 시작하는 절 → 빈 범위
    const start = Math.max(0, s.from + doc.pageOffset - 1);
    const end = Math.min(totalPages - 1, to + doc.pageOffset - 1);
    return { ...s, include: !!s.include, printedFrom: s.from, printedTo: to, start, end };
  });
}

// ── 5. 텍스트 → 청크 ─────────────────────────────────────────────
// label이 있으면 각 청크 앞에 "[절 이름]" 한 줄을 붙인다 (어느 절의 내용인지 검색·답변에 남기기 위함).
// 줄 단위로 묶기: 줄을 자르지 않고 size까지 모은다. size보다 긴 줄은 그 줄 하나가 한 청크(자르지 않음)
export function chunkLines(text, size = CHUNK_SIZE) {
  const lines = stripControl(text).replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const chunks = [];
  let cur = '';
  for (const line of lines) {
    if (cur && cur.length + 1 + line.length > size) { chunks.push(cur); cur = ''; }
    cur = cur ? `${cur}\n${line}` : line;
  }
  if (cur) chunks.push(cur);
  return chunks.filter((c) => c.length > MIN_CHUNK);
}

export function chunkText(text, label = null, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
  text = stripControl(text);   // txt·docx 경로도 같은 정리
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const chunks = [];
  let start = 0;
  while (start < normalized.length) {
    const end = Math.min(start + size, normalized.length);
    chunks.push(normalized.slice(start, end).trim());
    if (end === normalized.length) break;
    start += size - overlap;
  }
  return chunks.filter((c) => c.length > MIN_CHUNK).map((c) => (label ? `[${label}]\n${c}` : c));
}

// 파일 하나 → { units: [{ name, include, printed, chunks }], chunks(포함분), notes }
export function buildDocumentChunks({ rawPages, text }, doc, { byLine = false } = {}) {
  const notes = [];
  if (byLine && rawPages) notes.push('--by-line은 txt·md 전용이라 PDF에는 쓰지 않습니다.');
  if (!rawPages) {
    const chunks = byLine ? chunkLines(text) : chunkText(text);
    if (byLine) notes.push('줄 단위로 묶음(--by-line)');
    if (doc?.sections) notes.push('PDF가 아니라서 sections 설정을 무시하고 전체를 넣습니다.');
    return { units: [{ name: '(전체)', include: true, chunks, chars: text.length }], chunks, notes };
  }

  const { pages, stats } = cleanPdfPages(rawPages);
  notes.push(`정리: 반복 머리말 ${stats.header}줄, 쪽 번호 ${stats.pageNumber}줄, 목차 점선 ${stats.toc}줄, 세로 글자 ${stats.vertical}줄 제거`);

  if (!doc?.sections) {
    const all = pages.join('\n\n');
    const chunks = chunkText(all);
    return { units: [{ name: '(전체)', include: true, chunks, chars: all.length }], chunks, notes, pages: rawPages.length };
  }

  // 쪽 번호 오프셋 검증: 포함하는 쪽에서 본문에 찍힌 쪽 번호를 읽어 from + pageOffset과 맞는지 본다
  const ranges = sectionPageRanges(doc, rawPages.length);
  let checked = 0, matched = 0;
  for (const r of ranges.filter((x) => x.include)) {
    for (let i = r.start; i <= r.end; i++) {
      const printed = detectPrintedPage(rawPages[i]);
      if (printed == null) continue;
      checked++;
      if (printed === i + 1 - doc.pageOffset) matched++;
    }
  }
  const ratio = checked ? matched / checked : 0;
  notes.push(`쪽 번호 확인: 포함 쪽 중 번호를 읽은 ${checked}쪽에서 ${matched}쪽 일치 (pageOffset ${doc.pageOffset})`);
  if (checked < 5 || ratio < 0.9) notes.push(`⚠️  쪽 번호 오프셋이 맞지 않을 수 있습니다. pageOffset을 확인하세요.`);

  const units = ranges.map((r) => {
    const body = r.end >= r.start ? pages.slice(r.start, r.end + 1).join('\n\n') : '';
    return {
      name: r.name, include: r.include, note: r.note,
      printed: r.end >= r.start ? `${r.printedFrom}–${r.printedTo}` : '(목차상 다음 절과 같은 쪽)',
      chars: body.length,
      chunks: body ? chunkText(body, r.name) : [],
    };
  });
  return { units, chunks: units.filter((u) => u.include).flatMap((u) => u.chunks), notes, pages: rawPages.length };
}

// ── 6. 임베딩 (batchEmbedContents, 429·5xx는 기다렸다가 재시도) ──
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const estimateTokens = (texts) => texts.reduce((n, t) => n + Math.ceil(t.length / CHARS_PER_TOKEN), 0);

// 최근 windowMs 동안 보낸 토큰·요청 수를 세어, 다음 묶음을 보내면 예산을 넘을 때 기다린다.
// 묶음 하나가 예산보다 크면 창이 비었을 때 보낸다(멈추지 않게).
export function makeRatePacer({ tokensPerMinute = DEFAULT_TPM, requestsPerMinute = DEFAULT_RPM, windowMs = 60_000,
  now = () => Date.now(), sleepFn = sleep, log = () => {} } = {}) {
  const sent = [];   // { at, tokens, requests }
  const prune = (t) => { while (sent.length && t - sent[0].at >= windowMs) sent.shift(); };
  const sum = (k) => sent.reduce((n, x) => n + x[k], 0);
  return {
    async wait(tokens, requests = 1) {
      for (;;) {
        const t = now();
        prune(t);
        const fits = !sent.length || (sum('tokens') + tokens <= tokensPerMinute && sum('requests') + requests <= requestsPerMinute);
        if (fits) { sent.push({ at: t, tokens, requests }); return; }
        const waitMs = Math.max(1, sent[0].at + windowMs - t);
        log(`\n   ⏸  분당 한도 대비 ${Math.ceil(waitMs / 1000)}초 대기 (최근 1분 ${sum('tokens').toLocaleString()}토큰·${sum('requests')}건, 다음 묶음 약 ${tokens.toLocaleString()}토큰)`);
        await sleepFn(waitMs);
      }
    },
    get window() { prune(now()); return { tokens: sum('tokens'), requests: sum('requests') }; },
  };
}

export function makeGeminiEmbedder(geminiKey, { log = (m) => process.stdout.write(m) } = {}) {
  return async function embedBatch(texts) {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:batchEmbedContents`,
        {
          method: 'POST',
          // 키는 URL이 아니라 헤더로 (오류 메시지·로그에 주소째 남지 않게)
          headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify({
            requests: texts.map((text) => ({
              model: `models/${EMBED_MODEL}`,
              content: { parts: [{ text }] },
              outputDimensionality: EMBED_DIM,
            })),
          }),
        },
      );
      if (res.ok) {
        const json = await res.json();
        const vectors = (json.embeddings ?? []).map((e) => e.values);
        if (vectors.length !== texts.length) throw new Error(`임베딩 개수가 다릅니다: 요청 ${texts.length}, 응답 ${vectors.length}`);
        for (const v of vectors) {
          if (!Array.isArray(v) || v.length !== EMBED_DIM) throw new Error(`임베딩 차원이 ${EMBED_DIM}이 아닙니다: ${v?.length}`);
        }
        return vectors;
      }
      const body = (await res.text()).slice(0, 300);
      if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
        const ra = Number(res.headers.get('retry-after'));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : Math.min(60_000, 5_000 * 2 ** (attempt - 1));
        log(`\n   ⏳ Gemini ${res.status}, ${Math.round(wait / 1000)}초 후 재시도 (${attempt}/${MAX_RETRIES - 1})`);
        await sleep(wait);
        continue;
      }
      const hint = res.status === 429 ? ' (요청 한도 초과. 하루 한도라면 내일 같은 명령으로 이어서 넣을 수 있습니다)' : '';
      throw new Error(`Gemini 임베딩 오류 ${res.status}${hint}: ${body}`);
    }
  };
}

// ── 7. DB (legal_docs) ───────────────────────────────────────────
export function makeSupabaseStore(supabase) {
  return {
    async fetchExisting(source) {
      const rows = [];
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase.from('legal_docs')
          .select('id, chunk').eq('source', source).order('id').range(from, from + PAGE - 1);
        if (error) throw new Error(`기존 청크 조회 오류: ${error.message}`);
        rows.push(...data);
        if (data.length < PAGE) break;
      }
      return rows;
    },
    async insert(rows) {
      const { error } = await supabase.from('legal_docs').insert(rows);
      if (error) throw new Error(`DB 저장 오류: ${error.message}`);
    },
    async deleteIds(ids) {
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await supabase.from('legal_docs').delete().in('id', ids.slice(i, i + 100));
        if (error) throw new Error(`청크 삭제 오류: ${error.message}`);
      }
    },
  };
}

// 문서 하나를 DB와 맞춘다. 이미 있는 청크는 건너뛰고(이어서 넣기), 없는 것만 묶음으로 임베딩해 바로 저장한다.
// append가 아니면 이번 결과에 없는 예전 청크와 중복 청크를 마지막에 지운다.
export async function syncDocument({ source, chunks, store, embedBatch, batchSize = DEFAULT_BATCH, append = false,
  delayMs = BATCH_DELAY_MS, pacer = null, log = () => {} }) {
  const unique = [...new Set(chunks)];
  const existing = await store.fetchExisting(source);
  const have = new Map();
  const duplicateIds = [];
  for (const r of existing) {
    if (have.has(r.chunk)) duplicateIds.push(r.id);
    else have.set(r.chunk, r.id);
  }
  const todo = unique.filter((c) => !have.has(c));
  const kept = unique.length - todo.length;
  log(`   기존 ${existing.length}개 중 그대로 둘 것 ${kept}개, 새로 넣을 것 ${todo.length}개\n`);

  let inserted = 0;
  for (let i = 0; i < todo.length; i += batchSize) {
    const batch = todo.slice(i, i + batchSize);
    if (pacer) await pacer.wait(estimateTokens(batch), batch.length);   // 분당 토큰·요청 예산
    const vectors = await embedBatch(batch);
    await store.insert(batch.map((chunk, j) => ({ source, chunk, embedding: vectors[j] })));
    inserted += batch.length;
    log(`\r   🔢 임베딩·저장 ${inserted}/${todo.length}`);
    if (i + batchSize < todo.length && delayMs) await sleep(delayMs);
  }
  if (todo.length) log('\n');

  let deleted = 0;
  if (!append) {
    const want = new Set(unique);
    const staleIds = [...have].filter(([chunk]) => !want.has(chunk)).map(([, id]) => id);
    const ids = [...staleIds, ...duplicateIds];
    if (ids.length) {
      await store.deleteIds(ids);
      deleted = ids.length;
      log(`   🗑️  이번 결과에 없는 예전 청크 ${staleIds.length}개, 중복 ${duplicateIds.length}개 삭제\n`);
    }
  }
  return { kept, inserted, deleted, total: unique.length };
}

// ── 메인 ─────────────────────────────────────────────────────────
function printUnits(units, showAll) {
  const w = Math.max(...units.map((u) => u.name.length), 4);
  for (const u of units) {
    if (!showAll && !u.include) continue;
    const mark = u.include ? '✅ 포함' : '·  제외';
    console.log(`   ${mark}  ${u.name.padEnd(w)}  ${String(u.printed ?? '').padEnd(10)} 청크 ${String(u.chunks.length).padStart(4)}${u.note ? `  (${u.note})` : ''}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const SERVICE_KEY  = process.env.SUPABASE_SERVICE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  const GEMINI_KEY   = process.env.GEMINI_KEY;
  if (!opts.dryRun) {
    if (!SUPABASE_URL) fail('SUPABASE_URL 환경변수가 없습니다. (예: https://abcd1234.supabase.co)');
    if (!/^https:\/\/.+/.test(SUPABASE_URL)) fail('SUPABASE_URL은 https://로 시작해야 합니다.');
    if (!SERVICE_KEY) fail('SUPABASE_SERVICE_KEY 환경변수가 없습니다. (대시보드 Project Settings > API Keys의 secret 키 sb_secret_...)');
    if (!GEMINI_KEY) fail('GEMINI_KEY 환경변수가 없습니다.');
  }
  let cfg = null;
  if (opts.sections) {
    try { cfg = loadSectionsConfig(opts.sections); } catch (e) { fail(`--sections 설정 오류: ${e.message}`); }
  }
  const store = opts.dryRun ? null
    : makeSupabaseStore(createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } }));
  const embedBatch = opts.dryRun ? null : makeGeminiEmbedder(GEMINI_KEY);
  // 파일이 여러 개여도 분당 예산은 하나로 센다
  const pacer = opts.dryRun ? null
    : makeRatePacer({ tokensPerMinute: opts.tpm, requestsPerMinute: opts.rpm, log: (m) => process.stdout.write(m) });

  let totalChunks = 0;
  let totalTokens = 0;
  const failed = [];

  for (const file of opts.files) {
    const path = resolve(file);
    console.log(`\n📄 ${path}`);
    try {
      if (!existsSync(path)) throw new Error('파일이 없습니다.');
      const doc = findDocConfig(cfg, path);
      if (cfg && !doc) console.log('   (--sections 설정에 없는 파일 → 전체를 넣습니다)');

      const extracted = await extractFile(path);
      const { source, from } = decideSource(path, extracted.metaTitle, opts.title, doc?.title);
      console.log(`   제목(source): "${source}"  ← ${from}${from === '파일명' ? '  (바꾸려면 --title)' : ''}`);

      const allText = extracted.rawPages ? extracted.rawPages.join('\n') : extracted.text;
      // 스캔본 PDF는 글자 레이어가 없어서 거의 빈 텍스트가 나온다
      if (allText.replace(/\s/g, '').length < 200) {
        throw new Error('추출된 글자가 거의 없습니다. 스캔(이미지) PDF로 보입니다. 글자를 선택할 수 있는 PDF를 받거나 OCR 후 넣어 주세요.');
      }

      const built = buildDocumentChunks(extracted, doc, { byLine: opts.byLine });
      const unique = [...new Set(built.chunks)];
      const included = built.units.filter((u) => u.include);
      const chars = included.reduce((n, u) => n + u.chars, 0);
      console.log(`   ${built.pages ? `${built.pages}쪽, ` : ''}넣을 글자 ${chars.toLocaleString()}자, 청크 ${unique.length}개`
        + `${unique.length !== built.chunks.length ? ` (같은 내용 ${built.chunks.length - unique.length}개 제외)` : ''}`
        + ` (${CHUNK_SIZE}자, 겹침 ${CHUNK_OVERLAP}자)`);
      for (const n of built.notes) console.log(`   ${n}`);

      if (doc?.sections) {
        const excludedChunks = built.units.filter((u) => !u.include).reduce((n, u) => n + u.chunks.length, 0);
        console.log(`   절 ${built.units.length}개 중 ${included.length}개 포함 (제외한 절의 청크 ${excludedChunks}개)`);
        printUnits(built.units, opts.dryRun);
      }

      if (opts.dryRun) {
        const samples = unique.length > 4 ? [unique[Math.floor(unique.length * 0.3)], unique[Math.floor(unique.length * 0.7)]] : unique.slice(0, 2);
        samples.forEach((c, i) => console.log(`   ── 샘플 ${i + 1} ──\n   ${c.replace(/\n/g, '\n   ')}`));
        totalChunks += unique.length;
        totalTokens += estimateTokens(unique);
        continue;
      }

      const r = await syncDocument({
        source, chunks: unique, store, embedBatch, batchSize: opts.batchSize, append: opts.append, pacer,
        log: (m) => process.stdout.write(m),
      });
      console.log(`   ✅ 완료: 새로 ${r.inserted}개, 그대로 ${r.kept}개, 삭제 ${r.deleted}개 → source 청크 ${r.total}개`);
      totalChunks += r.total;
    } catch (e) {
      console.error(`\n   ❌ ${e.message}`);
      if (!opts.dryRun) console.error('   저장된 청크는 남아 있습니다. 같은 명령을 다시 실행하면 이어서 넣습니다.');
      failed.push(file);
    }
  }

  console.log(`\n${opts.dryRun ? '🔍 미리보기' : '🎉 완료'}: 파일 ${opts.files.length - failed.length}/${opts.files.length}개, 청크 ${totalChunks}개`);
  if (opts.dryRun && totalChunks) {
    const minutes = Math.max(totalTokens / opts.tpm, totalChunks / opts.rpm);
    console.log(`   임베딩 예상: 약 ${totalTokens.toLocaleString()}토큰(글자 ÷ ${CHARS_PER_TOKEN}), 묶음 ${opts.batchSize}개씩, 분당 ${opts.tpm.toLocaleString()}토큰·${opts.rpm}건 예산이면 약 ${Math.ceil(minutes)}분`);
    if (totalChunks > EMBED_LIMITS.requestsPerDay * 0.9) {
      console.log(`   ⚠️  청크 ${totalChunks}개는 무료 등급 하루 한도(${EMBED_LIMITS.requestsPerDay.toLocaleString()}건)에 가깝거나 넘습니다. 하루에 다 못 넣으면 다음 날 같은 명령으로 이어서 넣습니다.`);
    }
  }
  if (failed.length) {
    console.log(`실패한 파일: ${failed.join(', ')}`);
    process.exit(1);
  }
}

// 테스트(scripts/test-ingest.mjs)에서 import할 때는 실행하지 않는다.
// macOS 경로는 NFD/NFC가 섞일 수 있어 정규화해서 비교한다.
const isMain = process.argv[1]
  && nfc(fileURLToPath(import.meta.url)) === nfc(resolve(process.argv[1]));
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });
