-- ============================================================
-- 016 질문 임베딩 캐시와 하루 사용량 (2026-12-01)
--
-- 2026-12-01 오후 회귀 평가가 Gemini 임베딩 무료 한도(하루 1,000건)를 다 써서
-- 한도가 풀리는 17:00 KST까지 운영의 지침 검색이 멈췄다(DEVLOG 같은 날).
-- 같은 질문 문장(공백·문장부호를 정리한 글)의 임베딩은 저장해 두고 다시 쓴다.
-- 회귀 질문은 매번 같으므로 두 번째 회차부터는 임베딩 API를 부르지 않는다.
--
--   query_embedding_cache : 키 = sha256("gemini-embedding-001|768|정리한 질문").
--                           질문 글 자체는 저장하지 않는다(개인 정보가 들어 있을 수 있음).
--                           30일 동안 쓰이지 않은 행은 새 행을 넣을 때 지운다.
--   embedding_usage_daily : Gemini 한도 기준일(태평양 시간 자정 = 17:00 KST에 바뀜)별
--                           임베딩 API 호출 수와 캐시 적중 수. 회귀 평가 전후로 확인한다.
--
-- 읽고 쓰는 곳은 Edge Function(service_role, _shared/embed.ts)뿐이므로
-- RLS를 켜고 anon·authenticated 권한은 회수한다(013과 같은 방식).
-- 다시 실행해도 안전하다.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.query_embedding_cache (
  key          text PRIMARY KEY,
  embedding    extensions.vector(768) NOT NULL,
  hits         integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS query_embedding_cache_last_used_idx ON public.query_embedding_cache (last_used_at);

CREATE TABLE IF NOT EXISTS public.embedding_usage_daily (
  quota_day  date PRIMARY KEY,           -- Gemini 하루 한도 기준일(America/Los_Angeles)
  api_calls  integer NOT NULL DEFAULT 0, -- 임베딩 API를 실제로 부른 수(성공한 것)
  cache_hits integer NOT NULL DEFAULT 0, -- 캐시로 대신한 수
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.query_embedding_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.embedding_usage_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.query_embedding_cache, public.embedding_usage_daily FROM anon, authenticated;

-- 캐시에서 꺼내기: 있으면 적중 수를 올리고 임베딩을 돌려준다. 없으면 NULL
CREATE OR REPLACE FUNCTION public.get_cached_query_embedding(p_key text)
RETURNS extensions.vector
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
  e extensions.vector;
BEGIN
  UPDATE public.query_embedding_cache
     SET hits = hits + 1, last_used_at = now()
   WHERE key = p_key
  RETURNING embedding INTO e;
  IF FOUND THEN
    INSERT INTO public.embedding_usage_daily AS u (quota_day, cache_hits)
    VALUES ((now() AT TIME ZONE 'America/Los_Angeles')::date, 1)
    ON CONFLICT (quota_day) DO UPDATE SET cache_hits = u.cache_hits + 1, updated_at = now();
  END IF;
  RETURN e;
END;
$$;

-- API로 받은 임베딩 넣기: 호출 수를 올리고, 오래 안 쓴 행을 지운다
CREATE OR REPLACE FUNCTION public.put_query_embedding(p_key text, p_embedding extensions.vector)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
BEGIN
  INSERT INTO public.embedding_usage_daily AS u (quota_day, api_calls)
  VALUES ((now() AT TIME ZONE 'America/Los_Angeles')::date, 1)
  ON CONFLICT (quota_day) DO UPDATE SET api_calls = u.api_calls + 1, updated_at = now();
  INSERT INTO public.query_embedding_cache (key, embedding)
  VALUES (p_key, p_embedding)
  ON CONFLICT (key) DO UPDATE SET last_used_at = now();
  DELETE FROM public.query_embedding_cache WHERE last_used_at < now() - interval '30 days';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_cached_query_embedding(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.put_query_embedding(text, extensions.vector) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_cached_query_embedding(text) TO service_role;
GRANT  EXECUTE ON FUNCTION public.put_query_embedding(text, extensions.vector) TO service_role;
