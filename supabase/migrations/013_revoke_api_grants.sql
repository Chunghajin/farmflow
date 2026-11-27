
-- ============================================================
-- 013 서버 전용 테이블과 트리거 함수의 API 권한 회수
--
-- Supabase는 public 스키마의 새 테이블·시퀀스·함수에 anon/authenticated
-- 권한을 기본으로 준다("Grant API access to new tables automatically").
-- 아래 테이블은 RLS를 켜고 정책을 두지 않아 지금도 0행·쓰기 거절이지만,
-- 막는 장치가 RLS 하나뿐이라 정책이 실수로 하나 생기면 바로 공개된다.
-- 읽고 쓰는 곳은 Edge Function·ingest-legal(service_role)과
-- seed(SQL Editor, postgres)뿐이고 클라이언트는 쓰지 않으므로 권한 자체를 뺀다.
--   graph_nodes, graph_edges : graph-rag (001, 012)
--   legal_docs               : legal-rag, defense-rag, consultant-rag, ingest-legal (000)
--
-- 트리거 함수는 SECURITY DEFINER라서 Supabase advisors가
-- "/rest/v1/rpc/<함수>로 anon이 실행 가능"이라고 경고한다(0028, 0029).
-- 트리거가 실행될 때는 EXECUTE 권한을 다시 확인하지 않으므로 회수해도 동작은 같다.
--   handle_new_user : 회원가입 트리거 (000)
--   rls_auto_enable : 대시보드의 "Enable RLS on new tables automatically"가 만든 함수.
--                     이 옵션을 끈 프로젝트에는 없으므로 있을 때만 회수한다.
--
-- 다시 실행해도 안전하다.
-- ============================================================

REVOKE ALL ON TABLE public.graph_nodes, public.graph_edges, public.legal_docs
  FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.legal_docs_id_seq FROM anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;
