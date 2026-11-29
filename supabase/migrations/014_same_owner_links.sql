-- ============================================================
-- 014 다른 사용자 소유 행끼리 연결 막기 (Codex 검수 #11, 2026-11-29)
--
-- RLS는 행 자신의 user_id만 본다. 그래서 외래키가 다른 사용자의 행을 가리켜도 저장됐다.
--   records.barn_id   → barns.id    (다른 사용자의 축사)
--   records.camera_id → cameras.id  (다른 사용자의 카메라)
--   attachments.record_id → records.id (다른 사용자의 기록)
-- 클라이언트는 남의 축사 id를 보통 알 수 없지만, id만 알면 자기 기록에 연결할 수 있었다.
-- service_role(analyze-snapshot 등)도 같은 규칙을 따른다(카메라 주인의 user_id로 기록을 넣으므로 통과).
--
-- 방식: BEFORE INSERT/UPDATE 트리거. 복합 외래키(id, user_id)로 하려면 barns·cameras·records에
-- 유니크 제약을 새로 만들어야 해서 트리거로 했다.
-- 확인 함수는 SECURITY DEFINER라 RLS와 상관없이 실제 소유자를 본다.
-- 대상 행이 없으면 일반 외래키 오류가 먼저 나므로 여기서는 "있는데 소유자가 다름"만 거절한다.
-- 적용 전 운영 DB에서 어긋난 행은 0건이었다(2026-11-29 조회).
-- 다시 실행해도 된다.
-- ============================================================

CREATE OR REPLACE FUNCTION public.enforce_record_links_same_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  owner uuid;
BEGIN
  IF NEW.barn_id IS NOT NULL THEN
    SELECT b.user_id INTO owner FROM public.barns b WHERE b.id = NEW.barn_id;
    IF FOUND AND owner IS DISTINCT FROM NEW.user_id THEN
      RAISE EXCEPTION 'records.barn_id는 같은 사용자의 축사만 가리킬 수 있습니다'
        USING ERRCODE = 'foreign_key_violation';
    END IF;
  END IF;
  IF NEW.camera_id IS NOT NULL THEN
    SELECT c.user_id INTO owner FROM public.cameras c WHERE c.id = NEW.camera_id;
    IF FOUND AND owner IS DISTINCT FROM NEW.user_id THEN
      RAISE EXCEPTION 'records.camera_id는 같은 사용자의 카메라만 가리킬 수 있습니다'
        USING ERRCODE = 'foreign_key_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_attachment_same_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  owner uuid;
BEGIN
  SELECT r.user_id INTO owner FROM public.records r WHERE r.id = NEW.record_id;
  IF FOUND AND owner IS DISTINCT FROM NEW.user_id THEN
    RAISE EXCEPTION 'attachments.record_id는 같은 사용자의 기록만 가리킬 수 있습니다'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- 연결 컬럼이나 user_id가 바뀔 때만 확인한다(축사 삭제로 barn_id가 NULL이 되는 경우는 통과)
DROP TRIGGER IF EXISTS records_links_same_owner ON public.records;
CREATE TRIGGER records_links_same_owner
  BEFORE INSERT OR UPDATE OF barn_id, camera_id, user_id ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_record_links_same_owner();

DROP TRIGGER IF EXISTS attachments_same_owner ON public.attachments;
CREATE TRIGGER attachments_same_owner
  BEFORE INSERT OR UPDATE OF record_id, user_id ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_attachment_same_owner();

-- 트리거 함수는 API(/rest/v1/rpc)로 부를 일이 없으므로 실행 권한을 회수한다(013과 같은 이유)
REVOKE EXECUTE ON FUNCTION public.enforce_record_links_same_owner() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_attachment_same_owner() FROM PUBLIC, anon, authenticated;
