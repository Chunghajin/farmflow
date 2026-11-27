// 법령·방역 지침 문서를 청크로 나눠 임베딩한 뒤 legal_docs(source, chunk, embedding)에 넣는다.
// legal-rag, defense-rag, consultant-rag가 search_legal_docs RPC로 이 테이블을 검색한다.
//
// 사용법
//   SUPABASE_URL=https://<project-ref>.supabase.co \
//   SUPABASE_SERVICE_KEY=<service_role 키> \
//   GEMINI_KEY=<Gemini API 키> \
//   node scripts/ingest-legal.mjs [옵션] <파일> [<파일> ...]
//
//   지원 형식: .pdf, .docx, .txt, .md   (HWP는 한글 프로그램에서 PDF로 저장한 뒤 넣는다)
//
// 옵션
//   --title "문서 제목"  source에 남길 제목. 파일을 하나만 넣을 때만 쓸 수 있다.
//                       안 주면 PDF 메타데이터의 제목 → 확장자를 뺀 파일명 순으로 정한다.
//                       source는 앱의 "참고한 지침"과 AI 답변의 출처 표시에 그대로 보이므로
//                       "아프리카돼지열병 긴급행동지침(SOP) 2025" 처럼 읽기 좋은 제목을 권장한다.
//   --append            같은 source로 이미 들어간 청크를 지우지 않고 뒤에 추가한다.
//                       (기본값: 같은 source의 기존 청크를 지우고 새로 넣는다 → 다시 실행해도 중복 없음)
//   --dry-run           텍스트 추출·청크 나누기까지만 하고 결과를 보여 준다. 키가 없어도 된다.
//
// 예)
//   node scripts/ingest-legal.mjs --title "아프리카돼지열병 긴급행동지침(SOP)" ~/Downloads/ASF_SOP.pdf
//   node scripts/ingest-legal.mjs docs/*.pdf
import mammoth from 'mammoth';
import { createClient } from '@supabase/supabase-js';
import { readFileSync, existsSync } from 'fs';
import { basename, extname, resolve } from 'path';

// ── 설정 ─────────────────────────────────────────────────────────
// 청크·임베딩 방식은 Edge Function의 질의 임베딩(embedQuery)과 맞춰야 검색이 된다.
const CHUNK_SIZE    = 500;   // 글자 수
const CHUNK_OVERLAP = 50;    // 앞 청크 끝부분 중복 (문맥 연결용)
const MIN_CHUNK     = 50;    // 이보다 짧은 조각은 버림
const EMBED_MODEL   = 'gemini-embedding-001';
const EMBED_DIM     = 768;   // legal_docs.embedding vector(768)
const INSERT_BATCH  = 50;
const EMBED_DELAY_MS = 200;  // Gemini 무료 등급 요청 한도 대비

// ── 인자 파싱 ────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = { title: null, append: false, dryRun: false, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--title') {
      opts.title = argv[++i];
      if (!opts.title) fail('--title 뒤에 문서 제목을 적어 주세요.');
    } else if (a.startsWith('--title=')) {
      opts.title = a.slice('--title='.length);
    } else if (a === '--append') {
      opts.append = true;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    } else if (a === '-h' || a === '--help') {
      printUsage();
      process.exit(0);
    } else if (a.startsWith('--')) {
      fail(`알 수 없는 옵션: ${a}`);
    } else {
      opts.files.push(a);
    }
  }
  if (opts.files.length === 0) { printUsage(); process.exit(1); }
  if (opts.title && opts.files.length > 1) {
    fail('--title은 파일을 하나만 넣을 때 쓸 수 있습니다. 파일마다 따로 실행해 주세요.');
  }
  return opts;
}

function printUsage() {
  console.log(`사용법: node scripts/ingest-legal.mjs [--title "문서 제목"] [--append] [--dry-run] <파일> [<파일> ...]
필요한 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY, GEMINI_KEY (--dry-run이면 불필요)
지원 형식: .pdf .docx .txt .md`);
}

function fail(msg) {
  console.error(`❌ ${msg}`);
  process.exit(1);
}

// ── 1. 파일 → 텍스트 (+ 메타데이터 제목) ─────────────────────────
async function extractPdf(buffer) {
  const { getDocumentProxy, extractText, getMeta } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  let metaTitle = null;
  try {
    const { info } = await getMeta(pdf);
    metaTitle = typeof info?.Title === 'string' ? info.Title : null;
  } catch { /* 메타데이터 없음 */ }
  return { text: text.map(cleanPdfPage).join('\n\n'), metaTitle, pages: totalPages };
}

// PDF 페이지 텍스트 정리: 쪽 번호 줄 제거, 공백 정리,
// 사용자 정의 영역(PUA, U+E000~F8FF) 문자 제거: HWP 글꼴의 글머리표 기호가 이 영역으로 나온다
function cleanPdfPage(page) {
  return page
    .split('\n')
    .map((l) => l.replace(/[-]/g, '').replace(/[ \t ]+/g, ' ').trim())
    .filter((l) => l && !/^[-–—\s]*\d{1,4}[-–—\s]*$/.test(l) && !/^\d{1,4}\s*\/\s*\d{1,4}$/.test(l))
    .join('\n');
}

async function extractFile(path) {
  const ext = extname(path).toLowerCase();
  const buffer = readFileSync(path);
  switch (ext) {
    case '.pdf':
      return extractPdf(buffer);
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

// ── 2. source(문서 제목) 정하기 ──────────────────────────────────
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

function decideSource(path, metaTitle, cliTitle) {
  if (cliTitle) return { source: cliTitle.trim(), from: '--title' };
  const meta = usableMetaTitle(metaTitle);
  if (meta) return { source: meta, from: 'PDF 메타데이터' };
  const name = basename(path, extname(path)).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { source: name, from: '파일명' };
}

// ── 3. 텍스트 → 청크 ─────────────────────────────────────────────
function chunkText(text, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const chunks = [];
  let start = 0;
  while (start < normalized.length) {
    const end = Math.min(start + size, normalized.length);
    chunks.push(normalized.slice(start, end).trim());
    if (end === normalized.length) break;
    start += size - overlap;
  }
  return chunks.filter((c) => c.length > MIN_CHUNK);
}

// ── 4. 청크 → 임베딩 (429면 기다렸다가 재시도) ──────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function embed(text, geminiKey) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent?key=${geminiKey}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: { parts: [{ text }] }, outputDimensionality: EMBED_DIM }),
      },
    );
    if (res.ok) {
      const json = await res.json();
      const values = json.embedding?.values;
      if (!Array.isArray(values) || values.length !== EMBED_DIM) {
        throw new Error(`임베딩 차원이 ${EMBED_DIM}이 아닙니다: ${values?.length}`);
      }
      return values;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 6) {
      const ra = Number(res.headers.get('retry-after'));
      const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : Math.min(60_000, 2_000 * 2 ** (attempt - 1));
      process.stdout.write(`\n⏳ Gemini ${res.status}, ${Math.round(wait / 1000)}초 후 재시도 (${attempt}/5)`);
      await sleep(wait);
      continue;
    }
    throw new Error(`Gemini 임베딩 오류 ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

// ── 메인 ─────────────────────────────────────────────────────────
async function main() {
  const opts = parseArgs(process.argv.slice(2));

  const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const SERVICE_KEY  = process.env.SUPABASE_SERVICE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  const GEMINI_KEY   = process.env.GEMINI_KEY;
  if (!opts.dryRun) {
    if (!SUPABASE_URL) fail('SUPABASE_URL 환경변수가 없습니다. (예: https://abcd1234.supabase.co)');
    if (!/^https:\/\/.+/.test(SUPABASE_URL)) fail('SUPABASE_URL은 https://로 시작해야 합니다.');
    if (!SERVICE_KEY) fail('SUPABASE_SERVICE_KEY 환경변수가 없습니다. (대시보드 Project Settings > API의 service_role 키)');
    if (!GEMINI_KEY) fail('GEMINI_KEY 환경변수가 없습니다.');
  }
  const supabase = opts.dryRun ? null : createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  let totalChunks = 0;
  const failed = [];

  for (const file of opts.files) {
    const path = resolve(file);
    console.log(`\n📄 ${path}`);
    try {
      if (!existsSync(path)) throw new Error('파일이 없습니다.');

      const { text, metaTitle, pages } = await extractFile(path);
      const { source, from } = decideSource(path, metaTitle, opts.title);
      console.log(`   제목(source): "${source}"  ← ${from}${from === '파일명' ? '  (바꾸려면 --title)' : ''}`);
      console.log(`   텍스트 ${text.length.toLocaleString()}자${pages ? `, ${pages}쪽` : ''}`);

      // 스캔본 PDF는 글자 레이어가 없어서 거의 빈 텍스트가 나온다
      if (text.replace(/\s/g, '').length < 200) {
        throw new Error('추출된 글자가 거의 없습니다. 스캔(이미지) PDF로 보입니다. 글자를 선택할 수 있는 PDF를 받거나 OCR 후 넣어 주세요.');
      }

      const chunks = chunkText(text);
      console.log(`   청크 ${chunks.length}개 (${CHUNK_SIZE}자, 겹침 ${CHUNK_OVERLAP}자)`);

      if (opts.dryRun) {
        chunks.slice(0, 3).forEach((c, i) => console.log(`   ── 청크 ${i + 1} ──\n   ${c.replace(/\n/g, '\n   ')}`));
        if (chunks.length > 3) console.log(`   … 외 ${chunks.length - 3}개`);
        totalChunks += chunks.length;
        continue;
      }

      // 임베딩을 모두 만든 뒤에 DB를 바꾼다 (중간에 실패해도 기존 데이터는 그대로)
      const rows = [];
      for (let i = 0; i < chunks.length; i++) {
        process.stdout.write(`\r   🔢 임베딩 ${i + 1}/${chunks.length}`);
        rows.push({ source, chunk: chunks[i], embedding: await embed(chunks[i], GEMINI_KEY) });
        await sleep(EMBED_DELAY_MS);
      }
      process.stdout.write('\n');

      if (!opts.append) {
        const { error, count } = await supabase.from('legal_docs').delete({ count: 'exact' }).eq('source', source);
        if (error) throw new Error(`기존 청크 삭제 오류: ${error.message}`);
        if (count) console.log(`   🗑️  같은 제목의 기존 청크 ${count}개 삭제`);
      }
      for (let i = 0; i < rows.length; i += INSERT_BATCH) {
        const { error } = await supabase.from('legal_docs').insert(rows.slice(i, i + INSERT_BATCH));
        if (error) throw new Error(`DB 저장 오류: ${error.message}`);
      }
      console.log(`   ✅ ${rows.length}개 저장`);
      totalChunks += rows.length;
    } catch (e) {
      console.error(`   ❌ ${e.message}`);
      failed.push(file);
    }
  }

  console.log(`\n${opts.dryRun ? '🔍 미리보기' : '🎉 완료'}: 파일 ${opts.files.length - failed.length}/${opts.files.length}개, 청크 ${totalChunks}개`);
  if (failed.length) {
    console.log(`실패한 파일: ${failed.join(', ')}`);
    process.exit(1);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
