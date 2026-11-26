import mammoth from 'mammoth';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { basename } from 'path';

// ── 설정 ─────────────────────────────────────────────────────────
const DOCX_PATH   = process.argv[2] ?? 'C:\\Users\\yoons\\Documents\\카카오톡 받은 파일\\가축지킴이 0522.docx';
const CHUNK_SIZE  = 500;   // 글자 수
const CHUNK_OVERLAP = 50;  // 앞 chunk 끝부분 중복 (문맥 연결용)

const SUPABASE_URL      = 'https://ykgsnvlxtpujcxpvafdp.supabase.co';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const GEMINI_KEY        = process.env.GEMINI_KEY;

if (!SUPABASE_SERVICE_KEY) {
  console.error('❌ SUPABASE_SERVICE_KEY 환경변수가 없습니다.');
  process.exit(1);
}
if (!GEMINI_KEY) {
  console.error('❌ GEMINI_KEY 환경변수가 없습니다.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// ── 1. docx → 텍스트 추출 ────────────────────────────────────────
async function extractText(filePath) {
  const buffer = readFileSync(filePath);
  const { value } = await mammoth.extractRawText({ buffer });
  return value.trim();
}

// ── 2. 텍스트 → chunk 배열 ───────────────────────────────────────
function chunkText(text, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + size, text.length);
    chunks.push(text.slice(start, end).trim());
    start += size - overlap;
  }
  return chunks.filter(c => c.length > 50); // 너무 짧은 조각 제거
}

// ── 3. 텍스트 → 임베딩 벡터 (Gemini text-embedding-004) ─────────
async function embed(text) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: { parts: [{ text }] }, outputDimensionality: 768 }),
    }
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini 임베딩 오류 ${res.status}: ${err}`);
  }
  const json = await res.json();
  return json.embedding.values; // float[]
}

// ── 4. Supabase에 저장 ───────────────────────────────────────────
async function upsertChunk(source, chunk, embedding) {
  const { error } = await supabase
    .from('legal_docs')
    .insert({ source, chunk, embedding });
  if (error) throw new Error(`DB 저장 오류: ${error.message}`);
}

// ── 메인 ─────────────────────────────────────────────────────────
async function main() {
  const source = basename(DOCX_PATH);
  console.log(`📄 파일: ${source}`);

  const text = await extractText(DOCX_PATH);
  console.log(`✅ 텍스트 추출 완료 (${text.length}자)`);

  const chunks = chunkText(text);
  console.log(`✂️  청킹 완료 (${chunks.length}개)`);

  for (let i = 0; i < chunks.length; i++) {
    process.stdout.write(`\r🔢 임베딩 + 저장 중... ${i + 1}/${chunks.length}`);
    const embedding = await embed(chunks[i]);
    await upsertChunk(source, chunks[i], embedding);
    // Gemini 무료 tier rate limit 방지
    await new Promise(r => setTimeout(r, 200));
  }

  console.log(`\n🎉 완료! ${chunks.length}개 chunk가 legal_docs에 저장됐습니다.`);
}

main().catch(e => { console.error(e); process.exit(1); });
