-- ============================================================
-- 012 감염 전파 그래프 테이블 잠금
-- 001에서 만든 graph_nodes / graph_edges에는 RLS가 없어서,
-- 번들에 공개된 anon 키만으로 PostgREST를 통해 누구나 읽고 쓸 수 있었다.
-- 이 테이블을 읽는 곳은 graph-rag Edge Function(service_role)뿐이고
-- 쓰는 곳은 seed(SQL Editor)뿐이므로, 정책 없이 RLS만 켠다.
-- ============================================================

ALTER TABLE public.graph_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.graph_edges ENABLE ROW LEVEL SECURITY;

-- get_subgraph(002)는 SECURITY INVOKER라 RLS가 켜지면 anon 호출은 빈 결과가 된다.
-- 클라이언트가 부를 이유가 없으므로 실행 권한도 service_role로 한정한다.
REVOKE EXECUTE ON FUNCTION public.get_subgraph(integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_subgraph(integer) FROM anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_subgraph(integer) TO service_role;
