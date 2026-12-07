-- 데모 계정 매일 자동 초기화 예약 (동료평가 기간 2026-12-07 ~ 12-18)
--
-- 함수는 migration 017_reset_demo_data.sql의 public.reset_demo_data()(데모 계정 기록)와
-- public.reset_graph_demo()(감염 전파 그래프 데모, metadata.seed = 'graph-demo' 행만).
-- 한 명령(한 트랜잭션)이라 둘 중 하나가 중단되면 둘 다 그날은 바뀌지 않는다.
-- 실행: npx supabase@latest db query --remote --file supabase/seed/demo-reset-cron.sql
--
-- pg_cron 시각은 UTC다. '0 19 * * *' = 매일 19:00 UTC = 다음 날 04:00 KST.
-- 끄는 걸 잊어도 2026-12-19 00:00 KST 이후에는 함수를 부르지 않는다(명령의 WHERE).
-- 같은 이름으로 다시 schedule하면 기존 작업을 덮어쓴다.

CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule(
  'reset-demo-data',
  '0 19 * * *',
  $$SELECT public.reset_demo_data(), public.reset_graph_demo() WHERE now() < timestamptz '2026-12-19 00:00:00+09'$$
);

SELECT jobid, jobname, schedule, command, active FROM cron.job ORDER BY jobid;

-- ── 확인 ──────────────────────────────────────────────────────
--   SELECT jobid, jobname, schedule, active FROM cron.job;
--   SELECT start_time, status, return_message FROM cron.job_run_details
--     WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'reset-demo-data')
--     ORDER BY start_time DESC LIMIT 5;
--
-- ── 끄기 (2026-12-19) ─────────────────────────────────────────
--   SELECT cron.unschedule('reset-demo-data');
--   -- 다른 예약 작업이 없으면 확장도 끌 수 있다: DROP EXTENSION pg_cron;
