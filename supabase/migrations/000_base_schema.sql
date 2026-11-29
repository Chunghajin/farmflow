-- ============================================================
-- 000 기본 스키마: 코드가 쓰지만 기존 migration(001~011)에 생성 코드가 없던 것들
-- 새 Supabase 프로젝트에서 000 → 012 순서로 적용한다 (SETUP.md 참고).
--
-- 원칙
-- - 001~011이 나중에 ADD COLUMN IF NOT EXISTS로 붙이는 컬럼은 여기서 만들지 않는다.
--     profiles: farm_types, livestock_count, cctv_barn_count, farm_setup_done (003)
--     notices : source_url (005)
--     records : video_url (006), form_data (008), lat, lon (010)
-- - barns는 records.barn_id FK 때문에 여기서 먼저 만든다. 정의는 004와 같아서
--   004의 CREATE TABLE IF NOT EXISTS는 건너뛰고, RLS 정책(barns_owner)은 004가 만든다.
-- - 컬럼 근거: src/lib/supabase.ts·db.ts 타입, 각 insert/update 코드,
--   scripts/scrape_notices.py, supabase/functions/analyze-snapshot.
--   코드에서 확인되지 않아 추측한 부분은 [추측] 주석으로 표시했다.
-- - Edge Function과 스크래퍼는 service_role로 접근하므로 RLS를 우회한다.
--   아래 RLS 정책은 클라이언트(anon 키 + 로그인 세션) 기준이다.
-- ============================================================


-- ── 확장 ────────────────────────────────────────────────────
-- Supabase 권장대로 extensions 스키마에 설치한다.
-- (gen_random_uuid()는 Postgres 13+ 기본 함수라 pgcrypto가 필요 없다)
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;


-- ── profiles ────────────────────────────────────────────────
-- 사용처: src/lib/auth.tsx(name, farm_setup_done), login.tsx(upsert id·name),
--         farm-setup.tsx(update), compensation.ts, checklist.tsx, consultant-rag
CREATE TABLE IF NOT EXISTS public.profiles (
  id             uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name           text NOT NULL DEFAULT '',
  farm_name      text,      -- [추측] 타입(Profile)에만 있고 읽고 쓰는 코드는 없음
  region         text,      -- [추측] 위와 같음
  livestock_type text,      -- [추측] 위와 같음 (현재 축종은 003의 farm_types를 씀)
  created_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = id);

-- login.tsx가 가입 직후 upsert하므로 insert·update 둘 다 필요
DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id) WITH CHECK ((SELECT auth.uid()) = id);

-- 회원가입 시 profiles 행 자동 생성
-- 이메일 확인이 켜져 있으면 가입 직후 세션이 없어 클라이언트 upsert가 RLS에 막힌다.
-- 트리거가 행을 먼저 만들어 두면 farm-setup의 update가 항상 대상 행을 찾는다.
-- 이름은 signUp의 options.data.name(login.tsx)에서 가져온다.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data ->> 'name', ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


-- ── barns (004와 같은 정의) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.barns (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name          text NOT NULL,
  kind          text NOT NULL DEFAULT '소',
  head_count    integer DEFAULT 0,
  status        text DEFAULT 'safe' CHECK (status IN ('safe', 'due', 'alert')),
  last_clean_at timestamptz,
  created_at    timestamptz DEFAULT now()
);
-- RLS 활성화와 barns_owner 정책은 004에서 만든다.


-- ── cameras ─────────────────────────────────────────────────
-- 사용처: register-camera.tsx(insert), (tabs)/cctv.tsx(select *), db.ts(hasCctvCameras),
--         analyze-snapshot(connection_type, manufacturer, rtsp_url, user_id, name)
CREATE TABLE IF NOT EXISTS public.cameras (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name            text NOT NULL,
  sub             text,
  connection_type text NOT NULL CHECK (connection_type IN ('p2p', 'rtsp')),
  manufacturer    text,   -- p2p: hikvision | dahua | hanwha | xmeye (analyze-snapshot 기준)
  serial_number   text,
  p2p_user        text,
  -- 주의: 평문 저장이다. register-camera.tsx가 비밀번호를 그대로 넣고, rtsp_url에도
  --       계정·비밀번호가 포함된다. 본인만 읽을 수 있게 RLS로 막지만 암호화는 아니다.
  p2p_password    text,
  rtsp_url        text,
  hls_url         text,   -- [추측] cctv.tsx가 읽기만 하고 쓰는 코드는 없음 (스트리밍 서버가 채울 자리)
  status          text NOT NULL DEFAULT 'idle'
                  CHECK (status IN ('detecting', 'recording', 'idle', 'offline')),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cameras_user_id_idx ON public.cameras(user_id);

ALTER TABLE public.cameras ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cameras_owner ON public.cameras;
CREATE POLICY cameras_owner ON public.cameras
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);


-- ── records ─────────────────────────────────────────────────
-- 방역 활동 기록 한 건 = 한 행. 사용처: db.ts(DbRecord, createRecord, stampTxHash 등),
-- checklist.tsx, compensation.ts, notification-engine.ts, send-push, consultant-rag,
-- analyze-snapshot(camera_id, snapshot_url, source 'cctv' insert)
CREATE TABLE IF NOT EXISTS public.records (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- 축사를 지워도 방역 기록(법정 보관 대상)은 남긴다
  barn_id      uuid REFERENCES public.barns(id) ON DELETE SET NULL,
  camera_id    uuid REFERENCES public.cameras(id) ON DELETE SET NULL,
  type         text NOT NULL,   -- 소독 | 차량 | 방문자 | 접종 | 점검 | 긴급 | 건강 | 근로자 | 교육 | 체크리스트 (db.ts TYPE_MAP)
  title        text NOT NULL DEFAULT '',
  image_url    text,
  snapshot_url text,
  tx_hash      text,            -- 위·변조 확인용 SHA-256 (db.ts computeTxHash)
  -- [추측] 앱에서 만든 기록의 기본값. 코드에서 확인되는 값은 analyze-snapshot의 'cctv'뿐이다.
  source       text NOT NULL DEFAULT 'app',
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS records_user_created_idx ON public.records(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS records_barn_created_idx ON public.records(barn_id, created_at DESC);

ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;

-- 클라이언트가 select·insert·update(tx_hash, form_data, lat/lon)를 한다.
-- 삭제하는 코드는 없지만 본인 기록 정리를 막을 이유가 없어 FOR ALL로 둔다. [추측]
DROP POLICY IF EXISTS records_owner ON public.records;
CREATE POLICY records_owner ON public.records
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);


-- ── notices ─────────────────────────────────────────────────
-- 공지사항. scripts/scrape_notices.py가 service_role로 넣고(tag, title, body, source_url),
-- 30일 지난 것을 지운다. 클라이언트는 읽기만 한다(db.ts fetchNotices, qa-chat, notification-engine).
CREATE TABLE IF NOT EXISTS public.notices (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tag        text NOT NULL DEFAULT '',   -- 검역본부 | 농식품부 | 축산원 | 질병 발생 ...
  title      text NOT NULL,
  body       text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
-- source_url text UNIQUE 는 005에서 추가한다.

CREATE INDEX IF NOT EXISTS notices_created_idx ON public.notices(created_at DESC);

ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;

-- 공지를 읽는 화면은 모두 로그인 후 화면이라 로그인 사용자만 읽게 한다.
-- 쓰기 정책은 두지 않는다 → 쓰기는 service_role(스크래퍼)만 가능.
DROP POLICY IF EXISTS notices_read_authenticated ON public.notices;
CREATE POLICY notices_read_authenticated ON public.notices
  FOR SELECT TO authenticated USING (true);


-- ── notifications ───────────────────────────────────────────
-- 사용처: db.ts fetchNotifications(select), markRead(update read)
-- [추측] 지금 이 테이블에 insert하는 코드는 없다. 앱 알림 화면은 로컬 store(useNotifStore)를 쓴다.
--        서버 쪽에서 알림을 넣게 될 때를 위한 자리로, 타입(Notification) 그대로 만든다.
CREATE TABLE IF NOT EXISTS public.notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title      text NOT NULL,
  body       text NOT NULL DEFAULT '',
  target     text NOT NULL DEFAULT 'notices' CHECK (target IN ('camera', 'records', 'notices')),
  read       boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON public.notifications(user_id, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);


-- ── legal_docs + search_legal_docs ──────────────────────────
-- 법령·방역 지침 청크와 임베딩(gemini-embedding-001, 768차원).
-- 넣는 곳: scripts/ingest-legal.mjs (service_role)
-- 읽는 곳: legal-rag, defense-rag, consultant-rag의 rpc('search_legal_docs') (service_role)
CREATE TABLE IF NOT EXISTS public.legal_docs (
  id         bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  source     text NOT NULL,            -- 문서 제목 (화면의 "참고한 지침"에 그대로 보임)
  chunk      text NOT NULL,
  embedding  extensions.vector(768),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS legal_docs_source_idx ON public.legal_docs(source);
CREATE INDEX IF NOT EXISTS legal_docs_embedding_idx
  ON public.legal_docs USING hnsw (embedding extensions.vector_cosine_ops);

-- 정책 없이 RLS만 켠다 → anon·authenticated는 접근 불가, service_role만 접근
ALTER TABLE public.legal_docs ENABLE ROW LEVEL SECURITY;

-- 코사인 유사도 순으로 match_count개를 돌려준다.
-- 함수들이 읽는 컬럼은 source, chunk 두 개다(similarity는 디버깅용).
CREATE OR REPLACE FUNCTION public.search_legal_docs(
  query_embedding extensions.vector(768),
  match_count     integer DEFAULT 5
)
RETURNS TABLE (id bigint, source text, chunk text, similarity double precision)
LANGUAGE sql
STABLE
SET search_path = public, extensions
AS $$
  SELECT d.id, d.source, d.chunk,
         1 - (d.embedding <=> query_embedding) AS similarity
  FROM public.legal_docs d
  WHERE d.embedding IS NOT NULL
  ORDER BY d.embedding <=> query_embedding
  LIMIT LEAST(GREATEST(COALESCE(match_count, 5), 1), 50);
$$;

-- Edge Function(service_role)만 호출한다. 클라이언트가 RPC로 직접 부를 이유가 없다.
REVOKE EXECUTE ON FUNCTION public.search_legal_docs(extensions.vector, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.search_legal_docs(extensions.vector, integer) FROM anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.search_legal_docs(extensions.vector, integer) TO service_role;


-- ── Storage: quarantine-images ──────────────────────────────
-- db.ts uploadImage가 {userId}/{timestamp}.jpg로 올리고 그 저장소 경로를 records.image_url에 저장한다.
-- 비공개 버킷(2026-11-29 015에서 전환, 새 프로젝트는 여기서 바로 비공개로 만든다).
-- 읽기·쓰기 모두 본인 폴더만(아래 정책). 화면은 서명 URL, ai-assist·analyze-snapshot은 secret 키로 직접 받는다.
-- [추측] 용량·형식 제한: 앱은 항상 image/jpeg로 올리고 ai-assist는 8MB까지 받는다.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('quarantine-images', 'quarantine-images', false, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public;

DROP POLICY IF EXISTS quarantine_images_insert_own ON storage.objects;
CREATE POLICY quarantine_images_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'quarantine-images'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS quarantine_images_select_own ON storage.objects;
CREATE POLICY quarantine_images_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'quarantine-images'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS quarantine_images_update_own ON storage.objects;
CREATE POLICY quarantine_images_update_own ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'quarantine-images'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS quarantine_images_delete_own ON storage.objects;
CREATE POLICY quarantine_images_delete_own ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'quarantine-images'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );
