-- 감염 전파 그래프(graph_nodes, graph_edges) 데모 데이터
--
-- 사용법: migration 000~012를 적용한 뒤 대시보드 SQL Editor(또는 psql)에서 이 파일 전체를 실행한다.
--         여러 번 실행해도 된다. metadata.seed = 'graph-demo'인 노드만 지우고 다시 넣는다
--         (엣지는 ON DELETE CASCADE로 함께 지워진다). 001의 예전 시드는 건드리지 않는다.
--
-- migration 017의 public.reset_graph_demo()가 같은 내용을 넣는다(pg_cron 매일 04:00 KST,
-- supabase/seed/demo-reset-cron.sql). 이 파일을 고치면 그 함수도 같이 고칠 것.
--
-- 왜 따로 만드나
--   get_subgraph(002)는 최근 14일 안의 이벤트만 본다. 001의 시드는 2025-05 날짜로 고정돼 있어서
--   새 프로젝트에서는 graph-rag가 늘 "관련 이동 기록이 없습니다"로 답한다.
--   여기서는 모든 시각을 실행 시점(now()) 기준 상대 날짜로 넣어 언제 실행해도 14일 안에 들어온다.
--   14일이 지나면 다시 실행할 것.
--
-- 시나리오 (아프리카돼지열병, 평가 문항 q02와 맞춤)
--   [확진] 여주 A 양돈농장 (ASF)  ← 실행일 기준 6일 전 확진
--     depth 1: 사료차 경기81바1234가 확진 전날(7일 전 09:00) 방문
--              양돈 컨설턴트 김OO이 7일 전 15:00 작업
--     depth 2: 같은 사료차가 그날 11:30 데모 농장(경기 이천), 14:00 이천 D 한우농장 방문
--              같은 컨설턴트가 5일 전 용인 F 양돈농장에서 작업
--   확진 농장과 연결되지 않은 기록(비교용, 결과에 나오면 안 됨)
--     분뇨수거차가 3일 전 데모 농장·안성 E 양계농장 방문
--   14일 창 밖의 기록(결과에 나오면 안 됨)
--     사료차가 20일 전 안성 E 양계농장 방문
--
-- get_subgraph는 엣지의 "출발 노드"를 따라 확장한다(fn.name = 직전 행의 from/to 이름).
-- 차량·작업자 → 농장 방향으로 넣었으므로 확진 농장에서 2단계까지 이어진다.
-- 이름으로 연결하므로 노드 이름은 서로 겹치지 않게 한다.

DO $$
DECLARE
  -- 노드 id (고정값: 다시 실행해도 같은 id)
  o_yeoju    uuid := 'a5f00000-0000-4000-8000-000000000001';
  f_demo     uuid := 'a5f00000-0000-4000-8000-000000000011';
  f_hanwoo   uuid := 'a5f00000-0000-4000-8000-000000000012';
  f_yongin   uuid := 'a5f00000-0000-4000-8000-000000000013';
  f_anseong  uuid := 'a5f00000-0000-4000-8000-000000000014';
  v_feed     uuid := 'a5f00000-0000-4000-8000-000000000021';
  v_manure   uuid := 'a5f00000-0000-4000-8000-000000000022';
  w_consult  uuid := 'a5f00000-0000-4000-8000-000000000031';
  -- 오늘 00:00(KST). 이벤트 시각은 "N일 전 + 하루 중 시각"으로 정한다
  today_kst  timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Seoul')) AT TIME ZONE 'Asia/Seoul';
  seed_tag   jsonb := '{"seed":"graph-demo"}';
  n_edges    int;
BEGIN
  -- ── 초기화 (이 seed가 넣은 것만) ──────────────────────────────
  DELETE FROM graph_nodes WHERE metadata ->> 'seed' = 'graph-demo';

  -- ── 노드 ──────────────────────────────────────────────────────
  INSERT INTO graph_nodes (id, type, name, metadata) VALUES
    (o_yeoju, 'outbreak', '[확진] 여주 A 양돈농장 (ASF)',
      seed_tag || jsonb_build_object(
        'region', '경기 여주', 'disease', '아프리카돼지열병', 'species', '돼지',
        'confirmed_at', to_char((today_kst - interval '6 days') AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD'),
        'status', '이동제한·일시이동중지')),
    (f_demo,    'farm', '데모 농장 (경기 이천, 한우·돼지)',
      seed_tag || '{"region":"경기 이천","species":"소·돼지","head":260}'),
    (f_hanwoo,  'farm', '이천 D 한우농장',
      seed_tag || '{"region":"경기 이천","species":"소","head":80}'),
    (f_yongin,  'farm', '용인 F 양돈농장',
      seed_tag || '{"region":"경기 용인","species":"돼지","head":1500}'),
    (f_anseong, 'farm', '안성 E 양계농장',
      seed_tag || '{"region":"경기 안성","species":"닭","head":30000}'),
    (v_feed,    'vehicle', '사료차 경기81바1234',
      seed_tag || '{"company":"OO사료","purpose":"사료 운반"}'),
    (v_manure,  'vehicle', '분뇨수거차 경기82사5678',
      seed_tag || '{"company":"OO환경","purpose":"분뇨 수거"}'),
    (w_consult, 'worker', '양돈 컨설턴트 김OO',
      seed_tag || '{"role":"방역 컨설팅"}');

  -- ── 엣지 ──────────────────────────────────────────────────────
  INSERT INTO graph_edges (from_node_id, to_node_id, relation_type, event_time, metadata) VALUES
    -- depth 1: 확진 농장과 직접 연결 (확진 전날 방문·작업)
    (v_feed,    o_yeoju,   'VISITED',   today_kst - interval '7 days' + interval '09:00', '{"purpose":"사료 납품"}'),
    (w_consult, o_yeoju,   'WORKED_AT', today_kst - interval '7 days' + interval '15:00', '{"task":"방역 컨설팅"}'),
    -- depth 2: 같은 차량·작업자가 이어서 들른 농장
    (v_feed,    f_demo,    'VISITED',   today_kst - interval '7 days' + interval '11:30', '{"purpose":"사료 납품","disinfected":"확인 안 됨"}'),
    (v_feed,    f_hanwoo,  'VISITED',   today_kst - interval '7 days' + interval '14:00', '{"purpose":"사료 납품"}'),
    (w_consult, f_yongin,  'WORKED_AT', today_kst - interval '5 days' + interval '10:00', '{"task":"방역 컨설팅"}'),
    -- 비교용: 확진 농장과 연결되지 않은 차량
    (v_manure,  f_demo,    'VISITED',   today_kst - interval '3 days' + interval '16:00', '{"purpose":"분뇨 수거"}'),
    (v_manure,  f_anseong, 'VISITED',   today_kst - interval '3 days' + interval '17:30', '{"purpose":"분뇨 수거"}'),
    -- 14일 창 밖: 결과에 나오면 안 됨
    (v_feed,    f_anseong, 'VISITED',   today_kst - interval '20 days' + interval '09:00', '{"purpose":"사료 납품"}');

  SELECT count(*) INTO n_edges
  FROM graph_edges e JOIN graph_nodes n ON n.id = e.from_node_id
  WHERE n.metadata ->> 'seed' = 'graph-demo';

  RAISE NOTICE '그래프 데모 생성 완료: 노드 8개, 엣지 %개 (확진일 %)',
    n_edges, to_char((today_kst - interval '6 days') AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD');
  -- get_subgraph는 같은 엣지를 depth별로 여러 번 돌려줄 수 있다(graph-rag가 중복 제거)
  RAISE NOTICE '확인: SELECT DISTINCT from_name, relation_type, to_name FROM get_subgraph(3);  → 5행 (분뇨수거차·20일 전 기록은 제외)';
END $$;
