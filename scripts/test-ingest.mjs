// scripts/ingest-legal.mjs 단위 테스트 (DB·Gemini 없이 가짜 저장소와 가짜 임베더로)
//
//   node scripts/test-ingest.mjs
//
// 확인하는 것
// - 이어서 넣기: 이미 저장된 청크는 다시 임베딩하지 않음, 중간 실패 후 재실행 시 나머지만 넣음
// - 묶음 임베딩: batch-size만큼 묶어서 요청, 묶음마다 바로 저장
// - 정리: 이번 결과에 없는 예전 청크·중복 청크 삭제, --append면 삭제 안 함
// - PDF 쪽 정리: 반복 머리말, 쪽 번호, 목차 점선, 세로 글자 제거
// - --sections 쪽 범위 계산: pageOffset, 경계 쪽 포함 규칙, 같은 쪽에서 시작하는 절
// - 분당 한도 조절(pacer): 최근 60초 토큰·요청이 예산을 넘으면 기다림 (가짜 시계)
import {
  syncDocument, chunkLines, makeRatePacer, estimateTokens, EMBED_LIMITS, stripControl, cleanPdfPages, sectionPageRanges, chunkText, detectPrintedPage, findDocConfig, loadSectionsConfig,
} from './ingest-legal.mjs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const results = [];
function check(name, cond, detail = '') {
  results.push(cond);
  console.log(`${cond ? '✅' : '❌'} ${name}${!cond && detail ? ` — ${detail}` : ''}`);
}

// ── 가짜 저장소·임베더 ───────────────────────────────────────────
function fakeStore(initial = []) {
  let nextId = 1;
  const rows = initial.map((r) => ({ id: nextId++, ...r }));
  return {
    rows,
    inserts: 0,
    async fetchExisting(source) { return rows.filter((r) => r.source === source).map(({ id, chunk }) => ({ id, chunk })); },
    async insert(batch) { this.inserts++; for (const r of batch) rows.push({ id: nextId++, ...r }); },
    async deleteIds(ids) { const s = new Set(ids); for (let i = rows.length - 1; i >= 0; i--) if (s.has(rows[i].id)) rows.splice(i, 1); },
  };
}
function fakeEmbedder({ failOnCall = null } = {}) {
  const e = {
    calls: 0, embedded: 0,
    async embedBatch(texts) {
      e.calls++;
      if (failOnCall && e.calls === failOnCall) throw new Error('Gemini 임베딩 오류 429 (테스트)');
      e.embedded += texts.length;
      return texts.map(() => Array(768).fill(0.1));
    },
  };
  return e;
}
const chunksN = (n, prefix = 'c') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const sync = (o) => syncDocument({ delayMs: 0, ...o });

// ── 1. 처음 넣기: 120개, 묶음 50 → 요청 3번, 묶음마다 저장 ─────
{
  const store = fakeStore(); const emb = fakeEmbedder();
  const r = await sync({ source: 'A', chunks: chunksN(120), store, embedBatch: emb.embedBatch, batchSize: 50 });
  check('처음 넣기: 120개를 50개씩 3번 요청', emb.calls === 3 && emb.embedded === 120, JSON.stringify(emb));
  check('처음 넣기: 묶음마다 저장(insert 3번), 120행', store.inserts === 3 && store.rows.length === 120 && r.inserted === 120);

  // ── 2. 같은 내용 다시 실행: 임베딩 0번, 변화 없음 ─────────────
  const emb2 = fakeEmbedder();
  const r2 = await sync({ source: 'A', chunks: chunksN(120), store, embedBatch: emb2.embedBatch, batchSize: 50 });
  check('다시 실행: 임베딩 요청 0번, 새로 0·삭제 0', emb2.calls === 0 && r2.inserted === 0 && r2.deleted === 0 && store.rows.length === 120);
}

// ── 3. 중간 실패 후 이어서 넣기 ─────────────────────────────────
{
  const store = fakeStore(); const emb = fakeEmbedder({ failOnCall: 2 });
  let err = null;
  try { await sync({ source: 'B', chunks: chunksN(120), store, embedBatch: emb.embedBatch, batchSize: 50 }); } catch (e) { err = e; }
  check('중간 실패: 두 번째 묶음에서 오류가 위로 전달됨', /429/.test(err?.message ?? ''));
  check('중간 실패: 첫 묶음 50개는 저장된 채로 남음', store.rows.length === 50);
  const emb2 = fakeEmbedder();
  const r = await sync({ source: 'B', chunks: chunksN(120), store, embedBatch: emb2.embedBatch, batchSize: 50 });
  check('재실행: 저장된 50개는 건너뛰고 나머지 70개만 임베딩', emb2.embedded === 70 && r.kept === 50 && r.inserted === 70, JSON.stringify(r));
  check('재실행: 최종 120행, 중복 없음', store.rows.length === 120 && new Set(store.rows.map((x) => x.chunk)).size === 120);
}

// ── 4. 내용이 바뀌면 예전 청크 삭제 / --append면 유지 ──────────
{
  const store = fakeStore([...chunksN(10, 'old').map((chunk) => ({ source: 'C', chunk })), { source: 'D', chunk: 'other' }]);
  const emb = fakeEmbedder();
  const r = await sync({ source: 'C', chunks: [...chunksN(5, 'old'), ...chunksN(3, 'new')], store, embedBatch: emb.embedBatch, batchSize: 50 });
  const c = store.rows.filter((x) => x.source === 'C').map((x) => x.chunk).sort();
  check('변경: 남는 5개 유지, 새 3개 추가, 빠진 5개 삭제', r.kept === 5 && r.inserted === 3 && r.deleted === 5 && c.length === 8, JSON.stringify(r));
  check('변경: 다른 source(D)는 건드리지 않음', store.rows.some((x) => x.source === 'D'));

  const store2 = fakeStore(chunksN(10, 'old').map((chunk) => ({ source: 'C', chunk })));
  const r2 = await sync({ source: 'C', chunks: chunksN(3, 'new'), store: store2, embedBatch: fakeEmbedder().embedBatch, append: true });
  check('--append: 예전 청크 10개를 지우지 않고 3개 추가', r2.deleted === 0 && store2.rows.length === 13);
}

// ── 5. 중복 정리 ─────────────────────────────────────────────────
{
  const store = fakeStore([{ source: 'E', chunk: 'x' }, { source: 'E', chunk: 'x' }, { source: 'E', chunk: 'y' }]);
  const emb = fakeEmbedder();
  const r = await sync({ source: 'E', chunks: ['x', 'y', 'y', 'z'], store, embedBatch: emb.embedBatch });
  check('중복: 입력의 같은 청크는 한 번만, DB의 중복 행은 삭제', emb.embedded === 1 && r.deleted === 1 && store.rows.length === 3, JSON.stringify(r));
}

// ── 6. PDF 쪽 정리 ───────────────────────────────────────────────
{
  // 실제 문서처럼 본문 줄은 쪽마다 글이 다르고, 머리말·쪽 번호만 숫자만 바뀌며 반복된다
  const words = ['소독', '출입', '차량', '신고', '예찰', '방역', '울타리', '전실', '분뇨', '사료',
    '축사', '장화', '방역복', '통제', '검사', '농장', '종사자', '가축', '이동', '세척'];
  const pages = words.map((w, i) =>
    [`${i + 1} ⚫ 구제역 긴급행동지침(SOP)`, `${w}에 관한 첫 문장`, 'Ⅲ', '미', '발', '생', `${w} 가운데 문장`,
      '가', `${i + 1}. ${w} 항목 ··········· ${i + 3}`, `${w} 다음 문장`, `${w} 끝 문장`, `- ${i + 1} -`].join('\n'));
  const { pages: out, stats } = cleanPdfPages(pages);
  const p = out[5];
  // 'Ⅲ'은 쪽 앞 3줄 안에서 매 쪽 반복되므로 머리말로 먼저 지워진다(그래서 header 40 = 문서명 20 + Ⅲ 20)
  check('정리: 반복 머리말("n ⚫ 문서명") 제거', !p.includes('⚫') && !p.includes('Ⅲ') && stats.header === 40, JSON.stringify(stats));
  check('정리: 쪽 번호 줄("- n -") 제거', !/- 6 -/.test(p) && stats.pageNumber === 20);
  check('정리: 목차 점선 줄 제거', !p.includes('항목') && stats.toc === 20);
  check('정리: 연속된 한 글자 줄(세로 글자) 제거, 한 줄짜리 한 글자는 유지', !/^미$|^발$|^생$/m.test(p) && /^가$/m.test(p) && stats.vertical === 60, JSON.stringify(p));
  check('정리: 본문 줄은 유지', ['방역에 관한 첫 문장', '방역 가운데 문장', '방역 다음 문장', '방역 끝 문장'].every((s) => p.includes(s)), JSON.stringify(p));
  check('쪽 번호 감지: "12 ⚫ 문서명", "- 7 -", "⚫ 3", "4 아프리카돼지열병 긴급행동지침(SOP)"',
    detectPrintedPage('12 ⚫ 구제역 긴급행동지침(SOP)\n본문') === 12 && detectPrintedPage('본문\n- 7 -') === 7
    && detectPrintedPage('⚫ 3\n제1장') === 3 && detectPrintedPage('4 아프리카돼지열병 긴급행동지침(SOP)\n본문') === 4
    && detectPrintedPage('본문만 있음\n둘째 줄') === null);
}

// ── 7. --sections 쪽 범위 ────────────────────────────────────────
{
  const doc = { pageOffset: 6, sections: [
    { name: 'A', from: 1, include: false },
    { name: 'B', from: 10, include: true },     // 다음 절(C)이 제외 → 경계 쪽 20까지
    { name: 'C', from: 20, include: false },
    { name: 'D', from: 30, include: true },     // 다음 절(E)도 포함 → 39까지
    { name: 'E', from: 40, include: true },
    { name: 'F', from: 40, include: false },    // E와 같은 쪽에서 시작 → 포함 절 E가 경계 쪽 40을 가져감
    { name: 'G', from: 50, include: false },    // 장 표지처럼 다음 절과 같은 쪽에서 시작하는 제외 절
    { name: 'H', from: 50, include: false },
  ] };
  const r = Object.fromEntries(sectionPageRanges(doc, 100).map((x) => [x.name, x]));
  check('범위: PDF 쪽 = 인쇄 쪽 + pageOffset', r.B.start === 15 && r.A.start === 6);
  check('범위: 포함 절 다음이 제외면 경계 쪽까지 포함 (B: 10–20)', r.B.printedTo === 20 && r.B.end === 25);
  check('범위: 포함 절 다음도 포함이면 경계 쪽 겹치지 않음 (D: 30–39)', r.D.printedTo === 39);
  check('범위: 다음 절과 같은 쪽에서 시작하는 포함 절은 그 쪽을 가져감 (E: 40–40)', r.E.printedTo === 40 && r.E.end === r.E.start);
  check('범위: 다음 절과 같은 쪽에서 시작하는 제외 절은 빈 범위 (G)', r.G.end < r.G.start);
  check('범위: 마지막 절은 문서 끝까지 (H: 50–94)', r.H.printedTo === 94 && r.H.end === 99);
}

// ── 8. 청크 머리표, 설정 파일 ────────────────────────────────────
{
  const cs = chunkText('가'.repeat(1200), '제3장 1. 평시 표준행동요령');
  check('청크: 각 청크 앞에 [절 이름] 한 줄', cs.length === 3 && cs.every((c) => c.startsWith('[제3장 1. 평시 표준행동요령]\n')));
  const cfgPath = join(dirname(fileURLToPath(import.meta.url)), 'sop-sections.json');
  const cfg = loadSectionsConfig(cfgPath);
  check('설정: scripts/sop-sections.json을 읽고 검증 통과', cfg.documents.length === 6);
  // macOS 파일명은 NFD로 올 수 있다
  const nfd = '/x/' + '럼피스킨 긴급행동지침(SOP) 전문 240719 개정.pdf'.normalize('NFD');
  check('설정: NFD 파일명도 같은 문서로 찾음', findDocConfig(cfg, nfd)?.pageOffset === 5);
}

// ── 9. 분당 한도 조절 (가짜 시계) ─────────────────────────────────
{
  check('한도 상수: 임베딩 분당 30K 토큰·100건, 하루 1,000건', EMBED_LIMITS.tokensPerMinute === 30000 && EMBED_LIMITS.requestsPerMinute === 100 && EMBED_LIMITS.requestsPerDay === 1000);
  const chunk500 = '가'.repeat(500);
  check('토큰 어림: 500자 청크 ≈ 385토큰(÷1.3), 20개 묶음 ≈ 7.7K', estimateTokens([chunk500]) === 385 && estimateTokens(Array(20).fill(chunk500)) === 7700);
  let t = 0; const sleeps = [];
  const pacer = makeRatePacer({ tokensPerMinute: 24000, requestsPerMinute: 90, now: () => t, sleepFn: async (ms) => { sleeps.push(ms); t += ms; } });
  for (let i = 0; i < 3; i++) { await pacer.wait(7700, 20); t += 1000; }
  check('pacer: 7.7K 묶음 3개(23.1K)는 기다리지 않음', sleeps.length === 0, JSON.stringify(sleeps));
  await pacer.wait(7700, 20);
  check('pacer: 4번째 묶음은 첫 묶음이 60초 창을 벗어날 때까지 기다림', sleeps.length === 1 && sleeps[0] === 57000, JSON.stringify(sleeps));
  const w = pacer.window;
  check('pacer: 대기 후 최근 1분 합계가 예산 이하', w.tokens <= 24000 && w.requests <= 90, JSON.stringify(w));
  // 분당 요청 예산: 토큰이 작아도 90건을 넘기면 기다림
  let t2 = 0; const s2 = [];
  const p2 = makeRatePacer({ tokensPerMinute: 24000, requestsPerMinute: 90, now: () => t2, sleepFn: async (ms) => { s2.push(ms); t2 += ms; } });
  await p2.wait(100, 50); await p2.wait(100, 40); await p2.wait(100, 1);
  check('pacer: 분당 요청 90건을 넘기면 기다림', s2.length === 1 && s2[0] === 60000, JSON.stringify(s2));
  // 묶음 하나가 예산보다 커도 창이 비었으면 보냄(멈추지 않음)
  let t3 = 0; const s3 = [];
  const p3 = makeRatePacer({ tokensPerMinute: 24000, now: () => t3, sleepFn: async (ms) => { s3.push(ms); t3 += ms; } });
  await p3.wait(30000, 1);
  check('pacer: 예산보다 큰 묶음도 창이 비었으면 바로 보냄', s3.length === 0);
  // syncDocument가 묶음마다 pacer를 거침: 120청크(500자) → 20개씩 6묶음, 3묶음마다 1번 대기
  let t4 = 0; const s4 = [];
  const p4 = makeRatePacer({ tokensPerMinute: 24000, requestsPerMinute: 90, now: () => t4, sleepFn: async (ms) => { s4.push(ms); t4 += ms; } });
  const emb = fakeEmbedder();
  const chunks = Array.from({ length: 120 }, (_, i) => `${i}`.padEnd(500, '가'));
  const r = await sync({ source: 'P', chunks, store: fakeStore(), embedBatch: emb.embedBatch, batchSize: 20, pacer: p4 });
  check('sync + pacer: 20개씩 6번 요청, 분당 예산 때문에 1번 대기', emb.calls === 6 && r.inserted === 120 && s4.length === 1, JSON.stringify({ calls: emb.calls, sleeps: s4 }));
}

// ── --by-line: 줄을 자르지 않고 묶기 ─────────────────────────────
{
  const row = (i) => `퍼. 소독을 하지 않은 경우 — ${i}) 대상자${'가'.repeat(120)}: 1회 위반 50만원, 2회 위반 200만원, 3회 이상 위반 300만원`;
  const text = Array.from({ length: 7 }, (_, i) => row(i + 1)).join('\n');
  const chunks = chunkLines(text, 500);
  const allRows = chunks.flatMap((c) => c.split('\n'));
  check('by-line: 어떤 줄도 청크 사이에서 잘리지 않음', allRows.length === 7 && allRows.every((r) => r.endsWith('300만원')), JSON.stringify(chunks.map((c) => c.length)));
  check('by-line: 청크는 500자 이하(한 줄이 더 길 때만 예외)', chunks.every((c) => c.length <= 500));
  const long = chunkLines('짧은 줄 하나는 충분히 길게 씁니다 '.repeat(2) + '\n' + '긴'.repeat(700), 500);
  check('by-line: 500자보다 긴 줄은 자르지 않고 그 줄 하나가 청크', long.some((c) => c.length === 700));
}

// ── 10. 제어 문자 제거 (Postgres는 NUL을 저장하지 못함) ──────────────
{
  check('제어 문자: NUL·C1(U+009F)·DEL 제거, 탭·줄바꿈·한글은 유지', stripControl('가\u0000나\u009f다\u007f\t라\n마') === '가나다\t라\n마');
  const cs = chunkText('가'.repeat(300) + '\u0000' + '나'.repeat(300));
  check('제어 문자: chunkText 결과에 NUL 없음', cs.every((c) => !c.includes('\u0000')) && cs.join('').includes('가나'));
  const { pages } = cleanPdfPages(['머리\u0000말 본문입니다\u009f']);
  check('제어 문자: PDF 쪽 정리에서도 제거', pages[0].includes('머리말 본문입니다') && !/[\u0000\u009f]/.test(pages[0]), JSON.stringify(pages));
}

const failed = results.filter((x) => !x).length;
console.log(`\n결과: ${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
