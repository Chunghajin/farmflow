// migration 000~017과 seed를 PGlite(WASM Postgres + pgvector)에 임시로 적용해 보는 테스트
//
//   node scripts/test-migrations.mjs
//
// - Docker·Supabase 없이 메모리 DB에서 돈다. 실제 프로젝트에는 아무것도 보내지 않는다.
// - auth.users, auth.uid(), storage.buckets/objects, storage.foldername(), anon/authenticated/service_role
//   역할은 Supabase에만 있으므로 아래 STUB_SQL로 최소한만 흉내 낸다. 이 stub은 테스트 전용이고
//   migration 파일에는 들어가지 않는다.
// - 확인하는 것: 순서대로 적용했을 때 에러 없음, 000·012 재실행 가능, 회원가입 트리거,
//   테이블별 RLS, 스토리지 본인 폴더 정책, search_legal_docs 반환 형식·권한,
//   get_subgraph 권한, 서버 전용 테이블·트리거 함수 권한 회수(013), 다른 사용자 행 연결 거절(014),
//   demo.sql·graph-demo.sql 실행 결과.
// - 한계: stub은 Supabase의 실제 auth/storage 스키마와 다르다(컬럼 일부만 있음).
//   PostgREST·Storage API·GoTrue를 거치는 동작은 확인하지 못한다.
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const SEED = join(ROOT, 'supabase/seed');

// ── Supabase 최소 stub (테스트 전용) ─────────────────────────────
const STUB_SQL = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
CREATE TABLE auth.users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email              text,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
  created_at         timestamptz DEFAULT now()
);
-- Supabase의 auth.uid()처럼 요청 JWT의 sub를 읽는다 (테스트에서는 set_config로 넣음)
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE SCHEMA storage;
CREATE TABLE storage.buckets (
  id                 text PRIMARY KEY,
  name               text NOT NULL,
  public             boolean DEFAULT false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz DEFAULT now()
);
CREATE TABLE storage.objects (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id  text REFERENCES storage.buckets(id),
  name       text,
  owner      uuid,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
-- Supabase storage.foldername과 같은 동작: 마지막(파일명)을 뺀 경로 조각 배열
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE _parts text[];
BEGIN
  SELECT string_to_array(name, '/') INTO _parts;
  RETURN _parts[1:array_length(_parts, 1) - 1];
END $$;

-- Supabase 기본 권한과 비슷하게: 스키마 사용, public 테이블 전체 권한(접근 제한은 RLS가 담당)
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES    TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;

-- 대시보드 "Enable RLS on new tables automatically"가 만드는 함수 흉내 (013이 EXECUTE를 회수하는지 확인용).
-- 실제 함수는 이벤트 트리거로 새 테이블에 RLS를 켜지만, 여기서는 이름·반환형·SECURITY DEFINER만 맞춘다.
CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN END $$;

-- GoTrue가 auth.users에 쓸 때 쓰는 역할 흉내 (트리거 함수 EXECUTE를 회수해도 가입이 되는지 확인용)
CREATE ROLE supabase_auth_admin NOLOGIN;
GRANT USAGE ON SCHEMA auth TO supabase_auth_admin;
GRANT INSERT, SELECT ON auth.users TO supabase_auth_admin;
`;
// extensions 스키마 사용 권한은 000이 스키마를 만든 뒤에 준다
const POST_000_GRANTS = `GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;`;

// ── 결과 집계 ────────────────────────────────────────────────────
const results = [];
function record(ok, name, detail = '') {
  results.push({ ok, name, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const db = await PGlite.create({ extensions: { vector } });
const notices = [];
const onNotice = (n) => notices.push(n.message);

async function execFile(path, label = path) {
  try {
    await db.exec(readFileSync(path, 'utf8'));
    return true;
  } catch (e) {
    record(false, `적용: ${label}`, e.message);
    return false;
  }
}

// 역할·JWT sub를 바꿔 쿼리 실행 (트랜잭션 안에서 SET LOCAL → 끝나면 원래대로)
async function as(role, userId, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId ?? '']);
    await tx.exec(`SET LOCAL ROLE ${role}`);
    return fn(tx);
  });
}
async function expectOk(name, fn, check) {
  try {
    const r = await fn();
    const msg = check ? check(r) : null;
    record(!msg, name, msg ?? '');
  } catch (e) {
    record(false, name, `예상치 못한 에러: ${e.message}`);
  }
}
async function expectError(name, fn, pattern) {
  try {
    await fn();
    record(false, name, '에러가 나야 하는데 성공함');
  } catch (e) {
    const ok = !pattern || pattern.test(e.message);
    record(ok, name, ok ? `막힘: ${e.message}` : `다른 에러: ${e.message}`);
  }
}

// ── 1. stub + migration 순서대로 적용 ────────────────────────────
await db.exec(STUB_SQL);
const files = readdirSync(MIGRATIONS).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
let allApplied = true;
for (const f of files) {
  const ok = await execFile(join(MIGRATIONS, f), f);
  if (!ok) { allApplied = false; break; }
  if (f.startsWith('000_')) await db.exec(POST_000_GRANTS);
}
if (allApplied) record(true, `migration ${files.length}개 순서대로 적용`, files.join(', '));

// 재실행 가능 여부: 000·012·013·014·015는 다시 실행해도 에러가 없어야 한다
for (const f of files.filter((f) => /^(000|012|013|014|015)_/.test(f))) {
  const ok = await execFile(join(MIGRATIONS, f), `${f} 재실행`);
  if (ok) record(true, `${f} 다시 실행해도 에러 없음`);
}

if (!allApplied) {
  summary();
  process.exit(1);
}

// ── 2. 회원가입 트리거 ───────────────────────────────────────────
const A = '11111111-aaaa-4aaa-8aaa-000000000001';
const B = '22222222-bbbb-4bbb-8bbb-000000000002';
await db.query(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ($1, 'a@farmflow.local', '{"name":"농장주A"}'), ($2, 'b@farmflow.local', '{}')`, [A, B]);
await expectOk('회원가입 트리거: profiles 행 자동 생성 (메타데이터 name 반영)',
  () => db.query(`SELECT id, name FROM profiles ORDER BY name DESC`),
  (r) => (r.rows.length === 2 && r.rows.find((x) => x.id === A)?.name === '농장주A'
    && r.rows.find((x) => x.id === B)?.name === '' ? null : JSON.stringify(r.rows)));
// 013이 handle_new_user의 EXECUTE를 회수해도, 트리거 실행 때는 권한을 다시 보지 않으므로 가입이 된다
const C = '44444444-cccc-4ccc-8ccc-000000000004';
await expectOk('회원가입 트리거(013): EXECUTE 없는 역할(supabase_auth_admin 흉내)이 가입시켜도 profiles 생성',
  () => db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE supabase_auth_admin`);
    await tx.query(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'c@farmflow.local', '{"name":"농장주C"}')`, [C]);
    await tx.exec(`RESET ROLE`);
    return tx.query(`SELECT name FROM profiles WHERE id = $1`, [C]);
  }),
  (r) => (r.rows[0]?.name === '농장주C' ? null : JSON.stringify(r.rows)));

// ── 3. RLS: profiles ─────────────────────────────────────────────
await expectOk('profiles: 본인 행만 보임',
  () => as('authenticated', A, (tx) => tx.query(`SELECT id FROM profiles`)),
  (r) => (r.rows.length === 1 && r.rows[0].id === A ? null : `보인 행 ${r.rows.length}개`));
await expectOk('profiles: login.tsx처럼 본인 upsert 가능',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO profiles (id, name) VALUES ($1, '새이름') ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`, [A])));
await expectOk('profiles: farm-setup.tsx의 update(003 컬럼) 가능',
  () => as('authenticated', A, (tx) => tx.query(
    `UPDATE profiles SET farm_types = ARRAY['소'], livestock_count = 10, farm_setup_done = true WHERE id = $1 RETURNING id`, [A])),
  (r) => (r.rows.length === 1 ? null : 'update된 행 없음'));
await expectOk('profiles: 남의 행 update는 0행',
  () => as('authenticated', A, (tx) => tx.query(`UPDATE profiles SET name = 'x' WHERE id = $1 RETURNING id`, [B])),
  (r) => (r.rows.length === 0 ? null : '남의 행이 바뀜'));
await expectOk('profiles: anon은 아무것도 못 봄',
  () => as('anon', null, (tx) => tx.query(`SELECT id FROM profiles`)),
  (r) => (r.rows.length === 0 ? null : `보인 행 ${r.rows.length}개`));

// ── 4. RLS: barns / cameras / records / attachments ─────────────
let barnA, camA, recA;
await expectOk('barns: 본인 축사 insert (004 정책)',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO barns (user_id, name, kind, head_count, address, farm_code) VALUES ($1, '1동', '소', 10, '이천', 'X') RETURNING id`, [A])),
  (r) => { barnA = r.rows[0]?.id; return barnA ? null : 'id 없음'; });
await expectOk('cameras: register-camera.tsx와 같은 p2p insert',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO cameras (user_id, name, sub, connection_type, manufacturer, serial_number, p2p_user, p2p_password, status)
     VALUES ($1, '입구', NULL, 'p2p', 'hikvision', 'SN1', 'admin', NULL, 'idle') RETURNING id`, [A])),
  (r) => { camA = r.rows[0]?.id; return camA ? null : 'id 없음'; });
await expectOk('cameras: rtsp insert',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO cameras (user_id, name, connection_type, rtsp_url, status) VALUES ($1, '축사', 'rtsp', 'rtsp://u:p@1.2.3.4:554/s', 'idle')`, [A])));
await expectOk('records: createRecord와 같은 insert + 006/008/010 컬럼',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO records (user_id, barn_id, type, title, image_url, tx_hash, lat, lon)
     VALUES ($1, $2, '소독', '분무 소독', NULL, NULL, 37.2, 127.4) RETURNING id, source, created_at`, [A, barnA])),
  (r) => { recA = r.rows[0]?.id; return recA && r.rows[0].source === 'app' ? null : JSON.stringify(r.rows[0]); });
await expectOk('records: form_data·tx_hash·video_url update',
  () => as('authenticated', A, (tx) => tx.query(
    `UPDATE records SET form_data = '{"checklist_item":"d1"}', tx_hash = 'abc', video_url = 'v' WHERE id = $1 RETURNING id`, [recA])),
  (r) => (r.rows.length === 1 ? null : 'update된 행 없음'));
await expectError('records: 남의 user_id로 insert는 거절',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO records (user_id, type, title) VALUES ($1, '소독', 'x')`, [B])), /row-level security/);
await expectOk('records: 다른 사용자(B)에게는 A의 기록이 안 보임',
  () => as('authenticated', B, (tx) => tx.query(`SELECT id FROM records`)),
  (r) => (r.rows.length === 0 ? null : `보인 행 ${r.rows.length}개`));
await expectOk('records: analyze-snapshot(service_role)의 CCTV 기록 insert',
  () => as('service_role', null, (tx) => tx.query(
    `INSERT INTO records (user_id, camera_id, barn_id, type, title, snapshot_url, source)
     VALUES ($1, $2, NULL, '소독', '[CCTV] 입구 · 소독 감지', 'https://x/s.jpg', 'cctv') RETURNING id`, [A, camA])),
  (r) => (r.rows.length === 1 ? null : 'insert 실패'));
await expectOk('attachments(009): 본인 기록에 첨부 insert',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO attachments (record_id, user_id, url) VALUES ($1, $2, 'https://x/r.jpg') RETURNING label`, [recA, A])),
  (r) => (r.rows[0]?.label === '영수증' ? null : JSON.stringify(r.rows)));
// 014: 다른 사용자 소유 행끼리 연결 거절 (RLS는 행 자신의 user_id만 봐서 예전에는 저장됐다)
let barnB, camB, recB;
await expectOk('014 준비: B의 축사·카메라·기록',
  () => as('authenticated', B, async (tx) => {
    barnB = (await tx.query(`INSERT INTO barns (user_id, name) VALUES ($1, 'B동') RETURNING id`, [B])).rows[0].id;
    camB = (await tx.query(`INSERT INTO cameras (user_id, name, connection_type) VALUES ($1, 'B캠', 'rtsp') RETURNING id`, [B])).rows[0].id;
    recB = (await tx.query(`INSERT INTO records (user_id, type, title) VALUES ($1, '소독', 'B기록') RETURNING id`, [B])).rows[0].id;
    return { rows: [1] };
  }));
await expectError('014: A의 기록에 B의 축사(barn_id) 연결은 거절',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO records (user_id, barn_id, type, title) VALUES ($1, $2, '소독', 'x')`, [A, barnB])), /같은 사용자의 축사/);
await expectError('014: A의 기록에 B의 카메라(camera_id) 연결은 거절',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO records (user_id, camera_id, type, title) VALUES ($1, $2, '소독', 'x')`, [A, camB])), /같은 사용자의 카메라/);
await expectError('014: A의 기존 기록을 B의 축사로 update도 거절',
  () => as('authenticated', A, (tx) => tx.query(
    `UPDATE records SET barn_id = $2 WHERE id = $1`, [recA, barnB])), /같은 사용자의 축사/);
await expectError('014: A의 첨부를 B의 기록(record_id)에 연결은 거절',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO attachments (record_id, user_id, url) VALUES ($1, $2, 'https://x/r.jpg')`, [recB, A])), /같은 사용자의 기록/);
await expectError('014: service_role도 소유자가 다른 카메라 연결은 거절',
  () => as('service_role', null, (tx) => tx.query(
    `INSERT INTO records (user_id, camera_id, type, title, source) VALUES ($1, $2, '소독', 'x', 'cctv')`, [A, camB])), /같은 사용자의 카메라/);
await expectOk('014: 본인 축사·카메라 연결은 그대로 됨',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO records (user_id, barn_id, camera_id, type, title) VALUES ($1, $2, $3, '소독', '본인 연결') RETURNING id`, [A, barnA, camA])),
  (r) => (r.rows.length === 1 ? null : 'insert 실패'));
await expectOk('014: 트리거 함수는 anon·authenticated가 실행할 수 없음',
  () => db.query(`SELECT has_function_privilege('authenticated', 'public.enforce_record_links_same_owner()', 'EXECUTE') AS a,
                         has_function_privilege('anon', 'public.enforce_attachment_same_owner()', 'EXECUTE') AS b`),
  (r) => (!r.rows[0].a && !r.rows[0].b ? null : JSON.stringify(r.rows[0])));

await expectOk('barns 삭제 시 records.barn_id는 NULL로 남음(기록 보존)',
  async () => {
    await as('authenticated', A, (tx) => tx.query(`DELETE FROM barns WHERE id = $1`, [barnA]));
    return db.query(`SELECT barn_id FROM records WHERE id = $1`, [recA]);
  },
  (r) => (r.rows.length === 1 && r.rows[0].barn_id === null ? null : JSON.stringify(r.rows)));

// ── 5. RLS: notices / notifications ─────────────────────────────
await db.query(`INSERT INTO notices (tag, title, body, source_url) VALUES ('검역본부', '공지', '본문', 'https://n/1')`);
await expectOk('notices: 로그인 사용자는 읽기 가능',
  () => as('authenticated', A, (tx) => tx.query(`SELECT title FROM notices`)),
  (r) => (r.rows.length === 1 ? null : `보인 행 ${r.rows.length}개`));
await expectOk('notices: anon은 0행',
  () => as('anon', null, (tx) => tx.query(`SELECT title FROM notices`)),
  (r) => (r.rows.length === 0 ? null : `보인 행 ${r.rows.length}개`));
await expectError('notices: 로그인 사용자도 쓰기는 거절',
  () => as('authenticated', A, (tx) => tx.query(`INSERT INTO notices (tag, title, body) VALUES ('x','x','x')`)),
  /row-level security/);
await expectOk('notices: 스크래퍼(service_role) insert 가능, source_url 중복은 UNIQUE(005)',
  async () => {
    await as('service_role', null, (tx) => tx.query(`INSERT INTO notices (tag, title, body, source_url) VALUES ('농식품부','b','c','https://n/2')`));
    try { await db.query(`INSERT INTO notices (tag, title, body, source_url) VALUES ('x','x','x','https://n/2')`); return 'dup-ok'; }
    catch { return 'dup-blocked'; }
  },
  (r) => (r === 'dup-blocked' ? null : '중복 source_url이 들어감'));
await db.query(`INSERT INTO notifications (user_id, title, body, target) VALUES ($1, '알림', '내용', 'records')`, [A]);
await expectOk('notifications: 본인 것만 보이고 읽음 처리 가능',
  async () => {
    const seenByB = await as('authenticated', B, (tx) => tx.query(`SELECT id FROM notifications`));
    const upd = await as('authenticated', A, (tx) => tx.query(`UPDATE notifications SET read = true RETURNING read`));
    return { b: seenByB.rows.length, a: upd.rows };
  },
  (r) => (r.b === 0 && r.a.length === 1 && r.a[0].read === true ? null : JSON.stringify(r)));

// ── 6. 스토리지 정책 ─────────────────────────────────────────────
await expectOk('storage: quarantine-images 버킷이 비공개(015, 000도 비공개로 생성)',
  () => db.query(`SELECT public, file_size_limit FROM storage.buckets WHERE id = 'quarantine-images'`),
  (r) => (r.rows[0]?.public === false ? null : JSON.stringify(r.rows)));
await expectOk('storage: 본인 폴더({userId}/파일)에 업로드 가능',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('quarantine-images', $1, $2)`, [`${A}/1700000000000.jpg`, A])));
await expectError('storage: 남의 폴더 업로드는 거절',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('quarantine-images', $1, $2)`, [`${B}/x.jpg`, A])),
  /row-level security/);
await expectError('storage: 폴더 없이 루트 업로드도 거절',
  () => as('authenticated', A, (tx) => tx.query(
    `INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('quarantine-images', 'x.jpg', $1)`, [A])),
  /row-level security/);
await expectOk('storage: 서명 URL 근거 — 본인 폴더 객체만 SELECT 가능(B에게 A의 사진은 안 보임)',
  async () => {
    const a = await as('authenticated', A, (tx) => tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'quarantine-images'`));
    const b = await as('authenticated', B, (tx) => tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'quarantine-images'`));
    const anon = await as('anon', null, (tx) => tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'quarantine-images'`));
    return { a: a.rows.length, b: b.rows.length, anon: anon.rows.length };
  },
  (r) => (r.a === 1 && r.b === 0 && r.anon === 0 ? null : JSON.stringify(r)));
await expectError('storage: anon 업로드는 거절',
  () => as('anon', null, (tx) => tx.query(
    `INSERT INTO storage.objects (bucket_id, name) VALUES ('quarantine-images', $1)`, [`${A}/y.jpg`])),
  /row-level security/);

// ── 7. legal_docs / search_legal_docs ───────────────────────────
// 768차원 벡터: i번째 축만 1인 단위 벡터 (코사인 유사도 순서를 확인하기 쉽게)
const unit = (i, w = 1) => `[${Array.from({ length: 768 }, (_, k) => (k === i ? w : k === i + 1 ? 0.1 : 0)).join(',')}]`;
await db.query(`INSERT INTO legal_docs (source, chunk, embedding) VALUES
  ('ASF 긴급행동지침', '청크 0', $1), ('ASF 긴급행동지침', '청크 1', $2), ('구제역 긴급행동지침', '청크 2', $3)`,
  [unit(0), unit(1), unit(2)]);
await expectOk('search_legal_docs(service_role): source·chunk 반환, 유사도 순 정렬, match_count 적용',
  () => as('service_role', null, (tx) => tx.query(
    `SELECT source, chunk, round(similarity::numeric, 3) AS sim FROM search_legal_docs($1::extensions.vector, 2)`, [unit(1)])),
  (r) => (r.rows.length === 2 && r.rows[0].chunk === '청크 1' && 'source' in r.rows[0]
    ? null : JSON.stringify(r.rows)));
await expectOk('search_legal_docs: PostgREST처럼 JSON 배열 문자열을 vector로 캐스팅',
  () => as('service_role', null, (tx) => tx.query(
    `SELECT chunk FROM search_legal_docs($1::text::extensions.vector, 1)`, [JSON.stringify(Array.from({ length: 768 }, (_, k) => (k === 2 ? 1 : 0)))])),
  (r) => (r.rows[0]?.chunk === '청크 2' ? null : JSON.stringify(r.rows)));
await expectError('search_legal_docs: 로그인 사용자는 실행 권한 없음',
  () => as('authenticated', A, (tx) => tx.query(`SELECT * FROM search_legal_docs($1::extensions.vector, 1)`, [unit(0)])),
  /permission denied/);
await expectError('search_legal_docs: anon도 실행 권한 없음',
  () => as('anon', null, (tx) => tx.query(`SELECT * FROM search_legal_docs($1::extensions.vector, 1)`, [unit(0)])),
  /permission denied/);
await expectError('legal_docs(013): 로그인 사용자는 테이블 권한 없음',
  () => as('authenticated', A, (tx) => tx.query(`SELECT id FROM legal_docs`)),
  /permission denied/);
await expectError('legal_docs(013): anon 쓰기도 권한 없음',
  () => as('anon', null, (tx) => tx.query(`INSERT INTO legal_docs (source, chunk) VALUES ('x', 'x')`)),
  /permission denied/);
await expectOk('legal_docs(013): service_role은 그대로 읽음',
  () => as('service_role', null, (tx) => tx.query(`SELECT count(*)::int AS n FROM legal_docs`)),
  (r) => (r.rows[0].n === 3 ? null : `${r.rows[0].n}행`));
await expectOk('legal_docs: HNSW 인덱스 생성됨',
  () => db.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'legal_docs_embedding_idx'`),
  (r) => (/hnsw/.test(r.rows[0]?.indexdef ?? '') ? null : '인덱스 없음'));

// ── 7-1. 질문 임베딩 캐시(016) ───────────────────────────────────
await expectOk('embed cache(016): 없는 키는 NULL, 사용량도 그대로',
  () => as('service_role', null, async (tx) => ({
    e: (await tx.query(`SELECT get_cached_query_embedding('k1') AS e`)).rows[0].e,
    n: (await tx.query(`SELECT count(*)::int AS n FROM embedding_usage_daily`)).rows[0].n,
  })),
  (r) => (r.e === null && r.n === 0 ? null : JSON.stringify(r)));
await expectOk('embed cache(016): 넣으면 api_calls 1, 같은 키를 두 번 꺼내면 cache_hits 2, 같은 벡터',
  () => as('service_role', null, async (tx) => {
    await tx.query(`SELECT put_query_embedding('k1', $1::text::extensions.vector)`, [unit(3)]);
    await tx.query(`SELECT get_cached_query_embedding('k1')`);
    const e = (await tx.query(`SELECT get_cached_query_embedding('k1')::text AS e`)).rows[0].e;
    const u = (await tx.query(`SELECT api_calls, cache_hits FROM embedding_usage_daily`)).rows;
    const hits = (await tx.query(`SELECT hits FROM query_embedding_cache WHERE key = 'k1'`)).rows[0].hits;
    return { same: JSON.stringify(JSON.parse(e)) === JSON.stringify(JSON.parse(unit(3))), u, hits };
  }),
  (r) => (r.same && r.u.length === 1 && r.u[0].api_calls === 1 && r.u[0].cache_hits === 2 && r.hits === 2 ? null : JSON.stringify(r)));
await expectOk('embed cache(016): 같은 키를 다시 넣어도 오류 없음(동시 요청)',
  () => as('service_role', null, (tx) => tx.query(`SELECT put_query_embedding('k1', $1::text::extensions.vector)`, [unit(4)])),
  () => null);
await expectError('embed cache(016): 로그인 사용자는 캐시 함수 실행 권한 없음',
  () => as('authenticated', A, (tx) => tx.query(`SELECT get_cached_query_embedding('k1')`)),
  /permission denied/);
await expectError('embed cache(016): anon은 넣기 함수 실행 권한 없음',
  () => as('anon', null, (tx) => tx.query(`SELECT put_query_embedding('k2', $1::text::extensions.vector)`, [unit(0)])),
  /permission denied/);
await expectError('embed cache(016): 로그인 사용자는 캐시 테이블 권한 없음',
  () => as('authenticated', A, (tx) => tx.query(`SELECT key FROM query_embedding_cache`)),
  /permission denied/);
await expectError('embed cache(016): 로그인 사용자는 사용량 테이블 권한 없음',
  () => as('authenticated', A, (tx) => tx.query(`SELECT * FROM embedding_usage_daily`)),
  /permission denied/);

// ── 8. 그래프(001·002·012) ───────────────────────────────────────
await expectOk('get_subgraph: 001 시드만 있으면 0행 (2025-05 날짜라 14일 창 밖)',
  () => as('service_role', null, (tx) => tx.query(`SELECT * FROM get_subgraph(3)`)),
  (r) => (r.rows.length === 0 ? null : `${r.rows.length}행`));
await expectError('graph_nodes(013): anon은 테이블 권한 없음',
  () => as('anon', null, (tx) => tx.query(`SELECT id FROM graph_nodes`)),
  /permission denied/);
await expectError('graph_nodes(013): 로그인 사용자도 테이블 권한 없음',
  () => as('authenticated', A, (tx) => tx.query(`SELECT id FROM graph_nodes`)),
  /permission denied/);
await expectError('graph_edges(013): anon 쓰기 거절',
  () => as('anon', null, (tx) => tx.query(
    // 001 시드의 고정 id를 직접 지정 (SELECT로 고르면 RLS 때문에 0행 insert가 되어 "성공"처럼 보임)
    `INSERT INTO graph_edges (from_node_id, to_node_id, relation_type)
     VALUES ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'VISITED')`)),
  /permission denied/);
await expectOk('권한 회수(013): graph_*·legal_docs·시퀀스에 anon/authenticated 권한 0개, 트리거 함수 EXECUTE 없음',
  () => db.query(`
    SELECT
      (SELECT count(*)::int FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
        WHERE c.oid IN ('public.graph_nodes'::regclass, 'public.graph_edges'::regclass,
                        'public.legal_docs'::regclass, 'public.legal_docs_id_seq'::regclass)
          AND a.grantee IN ('anon'::regrole, 'authenticated'::regrole)) AS table_grants,
      (SELECT count(*)::int FROM unnest(ARRAY['public.handle_new_user()', 'public.rls_auto_enable()']) f(sig),
              unnest(ARRAY['anon', 'authenticated']) r(role)
        WHERE has_function_privilege(r.role, f.sig::regprocedure, 'EXECUTE')) AS fn_exec`),
  (r) => (r.rows[0].table_grants === 0 && r.rows[0].fn_exec === 0 ? null : JSON.stringify(r.rows[0])));
await expectError('get_subgraph(012): 로그인 사용자는 실행 권한 없음',
  () => as('authenticated', A, (tx) => tx.query(`SELECT * FROM get_subgraph(3)`)),
  /permission denied/);

// ── 9. seed: graph-demo.sql (두 번 실행) ─────────────────────────
for (const round of [1, 2]) {
  notices.length = 0;
  try {
    await db.exec(readFileSync(join(SEED, 'graph-demo.sql'), 'utf8'), { onNotice });
    record(true, `graph-demo.sql ${round}회차 실행`, notices[0] ?? '');
  } catch (e) {
    record(false, `graph-demo.sql ${round}회차 실행`, e.message);
  }
}
await expectOk('graph-demo: get_subgraph 결과(중복 제거) 5개 연결, 비교용·20일 전 기록 제외',
  () => as('service_role', null, (tx) => tx.query(
    `SELECT DISTINCT from_name, relation_type, to_name, min(depth) OVER (PARTITION BY from_name, to_name) AS d
     FROM get_subgraph(3) ORDER BY d, from_name, to_name`)),
  (r) => {
    const rows = [...new Map(r.rows.map((x) => [`${x.from_name}|${x.to_name}`, x])).values()];
    const names = rows.map((x) => `${x.from_name}→${x.to_name}`);
    console.log('   ', names.join('\n    '));
    const bad = names.some((n) => n.includes('분뇨수거차') || (n.includes('사료차') && n.includes('안성')));
    return rows.length === 5 && names.some((n) => n.includes('데모 농장')) && !bad ? null : `${rows.length}개`;
  });
await expectOk('graph-demo: 두 번 실행해도 노드 중복 없음',
  () => db.query(`SELECT count(*)::int AS n FROM graph_nodes WHERE metadata->>'seed' = 'graph-demo'`),
  (r) => (r.rows[0].n === 8 ? null : `노드 ${r.rows[0].n}개`));

// ── 10. seed: demo.sql ───────────────────────────────────────────
const DEMO = '33333333-dddd-4ddd-8ddd-000000000003';
await db.query(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'demo@farmflow.local', '{"name":"데모"}')`, [DEMO]);
const demoSql = readFileSync(join(SEED, 'demo.sql'), 'utf8')
  .replace(/(demo_user\s+uuid\s*:=\s*)'00000000-0000-0000-0000-000000000000'/, `$1'${DEMO}'`);
try {
  await db.exec(readFileSync(join(SEED, 'demo.sql'), 'utf8'));
  record(false, 'demo.sql: UUID를 안 바꾸면 중단되어야 함', '그냥 실행됨');
} catch (e) {
  record(/demo_user를/.test(e.message), 'demo.sql: UUID를 안 바꾸면 중단', e.message);
}
for (const round of [1, 2]) {
  notices.length = 0;
  try {
    await db.exec(demoSql, { onNotice });
    record(true, `demo.sql ${round}회차 실행`);
    if (round === 2) notices.forEach((n) => console.log(`    NOTICE: ${n}`));
  } catch (e) {
    record(false, `demo.sql ${round}회차 실행`, e.message);
  }
}
await expectOk('demo.sql: 데모 계정으로 로그인하면 본인 기록·축사가 보임',
  () => as('authenticated', DEMO, async (tx) => ({
    records: (await tx.query(`SELECT count(*)::int AS n FROM records`)).rows[0].n,
    barns: (await tx.query(`SELECT count(*)::int AS n FROM barns`)).rows[0].n,
    profile: (await tx.query(`SELECT farm_setup_done, farm_types FROM profiles`)).rows[0],
  })),
  (r) => (r.records > 0 && r.barns === 2 && r.profile?.farm_setup_done === true ? null : JSON.stringify(r)));
await expectOk('demo.sql: 오늘(KST) 소독 기록 없음, 3일 전 차량 기록 없음',
  () => db.query(`
    WITH t AS (SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Seoul')) AT TIME ZONE 'Asia/Seoul' AS d)
    SELECT
      (SELECT count(*)::int FROM records, t WHERE user_id = $1 AND type = '소독' AND created_at >= t.d) AS disinfect_today,
      (SELECT count(*)::int FROM records, t WHERE user_id = $1 AND type = '차량'
         AND created_at >= t.d - interval '3 days' AND created_at < t.d - interval '2 days') AS vehicle_3d,
      (SELECT count(*)::int FROM records, t WHERE user_id = $1 AND type = '차량'
         AND created_at >= t.d - interval '2 days' AND created_at < t.d - interval '1 days') AS vehicle_2d`, [DEMO]),
  (r) => {
    const x = r.rows[0];
    return x.disinfect_today === 0 && x.vehicle_3d === 0 && x.vehicle_2d === 1 ? null : JSON.stringify(x);
  });
await expectOk('demo.sql: 모든 기록에 tx_hash가 채워짐',
  () => db.query(`SELECT count(*)::int AS n FROM records WHERE user_id = $1 AND (tx_hash IS NULL OR length(tx_hash) <> 64)`, [DEMO]),
  (r) => (r.rows[0].n === 0 ? null : `빈 해시 ${r.rows[0].n}건`));

// ── 11. 017 reset_demo_data(): 운영 데모 UUID만 초기화 ───────────
// 위 demo.sql 사용자(DEMO)와 아래 OTHER 사용자의 행은 그대로여야 한다.
const PROD_DEMO = '1f0a97d0-3a7d-4b93-a851-53e853d7dba3';
const OTHER = '44444444-eeee-4eee-8eee-000000000004';
const othersSnapshot = () => db.query(`
  SELECT
    (SELECT count(*)::int FROM records  WHERE user_id <> $1) AS records,
    (SELECT count(*)::int FROM barns    WHERE user_id <> $1) AS barns,
    (SELECT coalesce(string_agg(id::text || ':' || coalesce(tx_hash, '') || ':' || created_at::text, ',' ORDER BY id), '')
       FROM records WHERE user_id <> $1) AS records_sig,
    (SELECT coalesce(string_agg(p::text, ',' ORDER BY id), '') FROM profiles p WHERE id <> $1) AS profiles_sig`, [PROD_DEMO])
  .then((r) => r.rows[0]);

await expectError('reset_demo_data: 데모 계정(UUID·이메일)이 없으면 중단',
  () => db.query(`SELECT public.reset_demo_data()`), /데모 계정이 없어 중단/);
// UUID는 맞지만 이메일이 다르면 중단
await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, 'someone@farmflow.local')`, [PROD_DEMO]);
await expectError('reset_demo_data: UUID가 같아도 이메일이 demo가 아니면 중단',
  () => db.query(`SELECT public.reset_demo_data()`), /데모 계정이 없어 중단/);
await db.query(`UPDATE auth.users SET email = 'demo@farmflow.local' WHERE id = $1`, [PROD_DEMO]);

// 다른 사용자: 축사 1개·기록 2건
await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, 'other@farmflow.local')`, [OTHER]);
await db.query(`
  WITH b AS (INSERT INTO barns (user_id, name, kind, head_count) VALUES ($1, '남의 축사', '소', 10) RETURNING id)
  INSERT INTO records (user_id, barn_id, type, title) SELECT $1, b.id, t, '남의 기록' FROM b, (VALUES ('소독'), ('차량')) v(t)`, [OTHER]);
// 데모 계정에 평가자가 남긴 기록처럼 하나 넣어 둔다(초기화 때 지워져야 함)
await db.query(`INSERT INTO records (user_id, type, title) VALUES ($1, '소독', '평가자가 넣은 기록')`, [PROD_DEMO]);

const before = await othersSnapshot();
for (const round of [1, 2]) {
  await expectOk(`reset_demo_data ${round}회차 실행`,
    () => db.query(`SELECT public.reset_demo_data() AS r`),
    (r) => {
      const x = r.rows[0].r;
      if (round === 2) console.log(`    결과: ${JSON.stringify(x)}`);
      return x.records === 23 && x.deleted_barns === (round === 1 ? 0 : 2) ? null : JSON.stringify(x);
    });
}
await expectOk('reset_demo_data: 다른 사용자(demo.sql 계정·OTHER 포함)의 기록·축사·프로필은 그대로',
  othersSnapshot,
  (after) => (JSON.stringify(after) === JSON.stringify(before) && after.records >= 2 && after.barns >= 3
    ? null : `전 ${JSON.stringify(before)} / 후 ${JSON.stringify(after)}`));
await expectOk('reset_demo_data: 평가자 기록은 지워지고 오늘 소독 0건·3일 전 차량 0건·축사 2개',
  () => db.query(`
    WITH t AS (SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Seoul')) AT TIME ZONE 'Asia/Seoul' AS d)
    SELECT
      (SELECT count(*)::int FROM records WHERE user_id = $1 AND title = '평가자가 넣은 기록') AS leftover,
      (SELECT count(*)::int FROM records, t WHERE user_id = $1 AND type = '소독' AND created_at >= t.d) AS disinfect_today,
      (SELECT count(*)::int FROM records, t WHERE user_id = $1 AND type = '차량'
         AND created_at >= t.d - interval '3 days' AND created_at < t.d - interval '2 days') AS vehicle_3d,
      (SELECT count(*)::int FROM barns WHERE user_id = $1) AS barns,
      (SELECT count(*)::int FROM records WHERE user_id = $1 AND (tx_hash IS NULL OR length(tx_hash) <> 64)) AS no_hash`, [PROD_DEMO]),
  (r) => {
    const x = r.rows[0];
    return x.leftover === 0 && x.disinfect_today === 0 && x.vehicle_3d === 0 && x.barns === 2 && x.no_hash === 0
      ? null : JSON.stringify(x);
  });
for (const role of ['anon', 'authenticated', 'service_role']) {
  await expectError(`reset_demo_data: ${role}는 실행 불가`,
    () => as(role, role === 'authenticated' ? PROD_DEMO : null, (tx) => tx.query(`SELECT public.reset_demo_data()`)),
    /permission denied/);
}

// ── 12. 017 reset_graph_demo(): metadata.seed = 'graph-demo' 행만 ──
// 001의 예전 시드(seed 표시 없음)가 비교 대상. 그 노드·엣지는 그대로여야 한다.
const graphOthers = () => db.query(`
  SELECT
    (SELECT coalesce(string_agg(n::text, ',' ORDER BY id), '') FROM graph_nodes n
       WHERE metadata ->> 'seed' IS DISTINCT FROM 'graph-demo') AS nodes_sig,
    (SELECT coalesce(string_agg(e::text, ',' ORDER BY e.id), '') FROM graph_edges e
       JOIN graph_nodes a ON a.id = e.from_node_id
       WHERE a.metadata ->> 'seed' IS DISTINCT FROM 'graph-demo') AS edges_sig,
    (SELECT count(*)::int FROM graph_nodes WHERE metadata ->> 'seed' IS DISTINCT FROM 'graph-demo') AS n`)
  .then((r) => r.rows[0]);
const gBefore = await graphOthers();
for (const round of [1, 2]) {
  await expectOk(`reset_graph_demo ${round}회차 실행`,
    () => db.query(`SELECT public.reset_graph_demo() AS r`),
    (r) => {
      const x = r.rows[0].r;
      if (round === 2) console.log(`    결과: ${JSON.stringify(x)}`);
      return x.nodes === 8 && x.edges === 8 && x.deleted_nodes === 8 ? null : JSON.stringify(x);
    });
}
await expectOk('reset_graph_demo: seed가 아닌 노드·엣지는 그대로',
  graphOthers,
  (after) => (JSON.stringify(after) === JSON.stringify(gBefore) && after.n > 0
    ? null : `전 ${gBefore.n}개 / 후 ${after.n}개, 서명 같음=${JSON.stringify(after) === JSON.stringify(gBefore)}`));
await expectOk('reset_graph_demo: get_subgraph 결과 5개 연결',
  () => db.query(`SELECT DISTINCT from_name, relation_type, to_name FROM get_subgraph(3)`),
  (r) => (r.rows.length === 5 ? null : `${r.rows.length}개`));
// seed가 아닌 노드에서 seed 노드로 가는 엣지가 생기면 아무것도 지우지 않고 중단
await db.query(`
  INSERT INTO graph_edges (from_node_id, to_node_id, relation_type, event_time)
  SELECT (SELECT id FROM graph_nodes WHERE metadata ->> 'seed' IS DISTINCT FROM 'graph-demo' LIMIT 1),
         'a5f00000-0000-4000-8000-000000000011', 'VISITED', now()`);
const gCross = await graphOthers();
await expectError('reset_graph_demo: seed·다른 노드를 잇는 엣지가 있으면 중단',
  () => db.query(`SELECT public.reset_graph_demo()`), /잇는 엣지 1개/);
await expectOk('reset_graph_demo: 중단됐을 때 그 엣지·다른 행 그대로',
  graphOthers, (after) => (JSON.stringify(after) === JSON.stringify(gCross) ? null : '바뀜'));
await db.query(`DELETE FROM graph_edges WHERE to_node_id = 'a5f00000-0000-4000-8000-000000000011'
  AND from_node_id IN (SELECT id FROM graph_nodes WHERE metadata ->> 'seed' IS DISTINCT FROM 'graph-demo')`);
for (const role of ['anon', 'authenticated', 'service_role']) {
  await expectError(`reset_graph_demo: ${role}는 실행 불가`,
    () => as(role, null, (tx) => tx.query(`SELECT public.reset_graph_demo()`)),
    /permission denied/);
}

summary();
await db.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);

function summary() {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n결과: ${results.length - failed.length}/${results.length} 통과${failed.length ? `, 실패 ${failed.length}` : ''}`);
}
