-- ============================================================
-- 017 데모 자동 초기화 함수 reset_demo_data()·reset_graph_demo() (2026-12-07)
--
-- 동료평가 기간(2026-12-07 ~ 12-18) 동안 데모 계정 기록을 매일 오늘 기준으로 다시 채운다.
-- 내용은 supabase/seed/demo.sql과 같다(최근 7일 기록, q01·q03 정답용으로 오늘 소독·3일 전 차량 기록을 뺌).
-- demo.sql을 고치면 이 함수도 같이 고칠 것.
--
-- 안전장치
--   - 대상 UUID는 함수 안에 고정한다(인자로 받지 않음).
--   - 그 UUID가 auth.users에 있고 이메일이 demo@farmflow.local일 때만 실행한다. 아니면 아무것도 지우지 않고 중단.
--   - DELETE·UPDATE는 모두 user_id = 데모 UUID(barns는 b.user_id) 조건으로만 한다.
--   - 실행 권한은 소유자(postgres, pg_cron 작업 실행 역할)만. anon·authenticated·service_role은 회수하므로
--     REST /rpc로는 부를 수 없다.
--
-- 예약 실행(pg_cron, 04:00 KST)은 기간 한정 운영 작업이라 migration에 넣지 않는다:
--   supabase/seed/demo-reset-cron.sql (켜기·확인·끄기 명령)
-- 다시 실행해도 안전하다.
-- ============================================================

CREATE OR REPLACE FUNCTION public.reset_demo_data()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  demo_user  constant uuid := '1f0a97d0-3a7d-4b93-a851-53e853d7dba3';  -- demo@farmflow.local (2026-11-28 생성)
  demo_email constant text := 'demo@farmflow.local';
  barn_cow   uuid := gen_random_uuid();
  barn_pig   uuid := gen_random_uuid();
  -- 오늘 00:00(KST). 기록 시각은 "N일 전 + 하루 중 시각"으로 정해 한국 날짜가 어긋나지 않게 한다
  today_kst  timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Seoul')) AT TIME ZONE 'Asia/Seoul';
  now_min    timestamptz := date_trunc('minute', now());   -- 오늘 기록이 미래 시각이 되지 않게 상한
  no_vehicle_day int := 3;                                  -- q03 정답: 차량 기록을 뺄 날(실행일 기준 N일 전)
  no_disinfect_day int := 0;                                -- q01 정답: 소독 기록을 뺄 날(0 = 오늘)
  deleted_records int;
  deleted_barns   int;
  inserted        int;
  q03_day    text;
  q01_answer text;
  d          int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = demo_user AND lower(email) = demo_email) THEN
    RAISE EXCEPTION 'reset_demo_data: auth.users에 % (%) 데모 계정이 없어 중단합니다.', demo_user, demo_email;
  END IF;

  -- ── 초기화 (demo_user 것만) ─────────────────────────────────
  DELETE FROM records WHERE user_id = demo_user;   -- attachments는 ON DELETE CASCADE
  GET DIAGNOSTICS deleted_records = ROW_COUNT;
  DELETE FROM barns   WHERE user_id = demo_user;
  GET DIAGNOSTICS deleted_barns = ROW_COUNT;

  -- ── 프로필: 농장 설정 완료 상태 ─────────────────────────────
  INSERT INTO profiles (id, name, farm_types, livestock_count, cctv_barn_count, farm_setup_done)
  VALUES (demo_user, '데모 농장주', ARRAY['소', '돼지'], 260, 0, true)
  ON CONFLICT (id) DO UPDATE SET
    name            = EXCLUDED.name,
    farm_types      = EXCLUDED.farm_types,
    livestock_count = EXCLUDED.livestock_count,
    cctv_barn_count = EXCLUDED.cctv_barn_count,
    farm_setup_done = EXCLUDED.farm_setup_done;

  -- ── 축사 2개 (kind 값은 앱과 같은 문자열) ───────────────────
  INSERT INTO barns (id, user_id, name, kind, head_count, status, address, created_at)
  VALUES
    (barn_cow, demo_user, '1번 한우동', '소',   60,  'safe', '경기도 이천시', today_kst - interval '30 days'),
    (barn_pig, demo_user, '2번 돈사',   '돼지', 200, 'safe', '경기도 이천시', today_kst - interval '30 days');

  -- ── 최근 7일 방역 기록 ──────────────────────────────────────
  FOR d IN 0..6 LOOP
    -- 매일 07:30: 소독(축사 번갈아). 단 no_disinfect_day(오늘)는 q01 정답용으로 일부러 뺀다
    IF d <> no_disinfect_day THEN
      INSERT INTO records (user_id, barn_id, type, title, created_at, form_data) VALUES
      (demo_user, CASE WHEN d % 2 = 0 THEN barn_cow ELSE barn_pig END, '소독', '축사 내부 분무 소독',
       LEAST(today_kst - make_interval(days => d) + interval '07:30', now_min),
       jsonb_build_object(
         'barnName', CASE WHEN d % 2 = 0 THEN '1번 한우동' ELSE '2번 돈사' END,
         'barnKind', CASE WHEN d % 2 = 0 THEN '소' ELSE '돼지' END,
         'disinfectTarget', '축사 내부 분무 소독',
         'method', '분무', 'chemical', '버콘S', 'concentration', '1:200',
         'amount', '20L', 'area', CASE WHEN d % 2 = 0 THEN '약 300㎡' ELSE '약 450㎡' END,
         'performer', '데모 농장주', 'notes', ''));
    END IF;

    -- 매일 08:00: 가축 건강 점검
    INSERT INTO records (user_id, barn_id, type, title, created_at, form_data) VALUES
    (demo_user, barn_cow, '건강', '가축 건강 일일 점검',
     LEAST(today_kst - make_interval(days => d) + interval '08:00', now_min),
     jsonb_build_object(
       'barnName', '1번 한우동', 'barnKind', '소', 'barnHeadCount', '60',
       'performer', '데모 농장주',
       'deadCount', '0', 'abnormalBehavior', 'no', 'appetiteLoss', 'no',
       'fever', 'no', 'cough', 'no', 'diarrhea', 'no', 'reportedToAuth', 'no',
       'healthNotes', '이상 없음'));

    -- 매일 10:00: 사료 차량 출입·차량 소독. 단 no_vehicle_day(3일 전)는 q03 정답용으로 일부러 뺀다
    IF d <> no_vehicle_day THEN
      INSERT INTO records (user_id, barn_id, type, title, created_at, form_data) VALUES
      (demo_user, NULL, '차량', '사료 차량 출입',
       LEAST(today_kst - make_interval(days => d) + interval '10:00', now_min),
       jsonb_build_object(
         'vehicleNumber', '12가 3456', 'vehicleType', '사료 차량', 'vehicleOrg', '데모사료',
         'disinfected', 'yes', 'vehicleMethod', '고압 분무', 'vehicleChemical', '버콘S',
         'vehicleConcentration', '1:200', 'performer', '데모 농장주'));
    END IF;
  END LOOP;

  -- 그 밖의 기록
  INSERT INTO records (user_id, barn_id, type, title, created_at, form_data) VALUES
  (demo_user, NULL, '방문자', '수의사 정기 방문',
   today_kst - interval '2 days' + interval '14:00',
   jsonb_build_object('performer', '데모 농장주', 'notes', '수의사 1명, 방역복·장화 착용 확인')),
  (demo_user, barn_pig, '점검', '신발소독조·대인소독시설 점검',
   today_kst - interval '1 day' + interval '15:00',
   jsonb_build_object('inspectionResult', '정상', 'actionTaken', '소독액 교체',
                      'defects', '', 'improvements', '', 'performer', '데모 농장주')),
  (demo_user, barn_cow, '점검', '울타리·방충망 점검',
   today_kst - interval '4 days' + interval '15:00',
   jsonb_build_object('inspectionResult', '보수 필요', 'actionTaken', '방충망 일부 교체',
                      'defects', '창문 방충망 찢어짐 1곳', 'improvements', '교체 완료', 'performer', '데모 농장주')),
  (demo_user, NULL, '교육', '방역교육',
   today_kst - interval '3 days' + interval '16:00',
   jsonb_build_object('educationType', '방역교육', 'educatorName', '데모 농장주',
                      'attendees', '근로자 2명', 'signedBy', '데모 농장주',
                      'educationNotes', '출입 시 소독 절차와 방역복 착용 교육', 'performer', '데모 농장주'));

  -- recDate/recTime(방역일지 표시용)
  UPDATE records SET form_data = form_data || jsonb_build_object(
      'recDate', to_char(created_at AT TIME ZONE 'Asia/Seoul', 'YYYY. FMMM. FMDD.'),
      'recTime', to_char(created_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI'))
  WHERE user_id = demo_user;

  -- 기록 확인 코드: 앱(db.ts computeTxHash)과 같은 공식 sha256("id|created_at|image_url")
  UPDATE records SET tx_hash = encode(sha256(convert_to(
      id::text || '|' ||
      to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"') || '|' ||
      coalesce(image_url, ''), 'UTF8')), 'hex')
  WHERE user_id = demo_user;

  -- 축사 마지막 소독 시각
  UPDATE barns b SET last_clean_at = (
    SELECT max(r.created_at) FROM records r WHERE r.barn_id = b.id AND r.type = '소독')
  WHERE b.user_id = demo_user;

  SELECT count(*) INTO inserted FROM records WHERE user_id = demo_user;
  q03_day := to_char((today_kst - make_interval(days => no_vehicle_day)) AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD');

  -- q01 정답: 오늘 미완료 필수 일간 항목 (demo.sql과 같은 계산, checklist.ts의 일간·필수 항목)
  SELECT string_agg(
           t.title || CASE WHEN t.penalty > 0 THEN ' (감액 위험 ' || t.penalty || '%)' ELSE '' END,
           ', ' ORDER BY t.penalty DESC, t.ord)
    INTO q01_answer
  FROM (VALUES
    (1,  'h1', '가축 건강 일일 점검',       10, '건강'),
    (2,  'h2', '폐사 개체 기록 및 신고',      0, '건강'),
    (3,  'd1', '소독조 소독액 농도 확인',    20, '소독'),
    (4,  'd2', '출입구 소독시설 가동 기록',   0, '소독'),
    (5,  'd3', '전실(前室) 소독 현황 점검',  20, '소독'),
    (6,  'v1', '사료 차량 출입 기록',        10, '차량'),
    (7,  'v2', '차량 하부 소독 실시',         0, '차량'),
    (8,  'f1', 'CCTV 정상 작동 확인',         0, NULL),
    (9,  'r1', '일일 예찰 기록 작성',        10, '건강'),
    (10, 'r2', '소독 일지 작성',              0, '소독')
  ) AS t(ord, id, title, penalty, rec_type)
  WHERE NOT EXISTS (
    SELECT 1 FROM records r
    WHERE r.user_id = demo_user
      AND r.created_at >= today_kst AND r.created_at < today_kst + interval '1 day'
      AND (r.form_data->>'checklist_item' = t.id
           OR (coalesce(r.form_data->>'checklist_item', '') = '' AND r.type = t.rec_type))
  );

  RAISE NOTICE 'reset_demo_data: 지운 기록 %건·축사 %개, 새 기록 %건, q03 차량 없는 날 %, q01 미완료 %',
    deleted_records, deleted_barns, inserted, q03_day, coalesce(q01_answer, '없음');

  RETURN jsonb_build_object(
    'today_kst',        to_char(today_kst AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD'),
    'deleted_records',  deleted_records,
    'deleted_barns',    deleted_barns,
    'records',          inserted,
    'q03_no_vehicle_day', q03_day,
    'q01_unfinished',   coalesce(q01_answer, '없음'));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reset_demo_data() FROM PUBLIC, anon, authenticated, service_role;


-- ============================================================
-- reset_graph_demo(): 감염 전파 그래프 데모(supabase/seed/graph-demo.sql)를 오늘 기준으로 다시 넣는다.
-- get_subgraph는 최근 14일 이벤트만 보므로 평가 기간 내내 graph-rag 답이 비지 않게 매일 갱신한다.
-- graph-demo.sql을 고치면 이 함수도 같이 고칠 것.
--
-- 지우는 범위: graph_nodes 중 metadata->>'seed' = 'graph-demo'인 행과, 그 노드끼리 잇는 엣지(CASCADE)뿐.
-- 안전장치: seed 노드와 seed가 아닌 노드를 잇는 엣지가 있거나(CASCADE로 같이 지워질 수 있음),
--           seed용 고정 id를 seed가 아닌 노드가 쓰고 있으면 아무것도 지우지 않고 중단한다.
-- ============================================================

CREATE OR REPLACE FUNCTION public.reset_graph_demo()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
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
  today_kst  timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Seoul')) AT TIME ZONE 'Asia/Seoul';
  seed_tag   jsonb := '{"seed":"graph-demo"}';
  n_crossing int;
  n_id_taken int;
  n_del_nodes int;
  n_nodes    int;
  n_edges    int;
BEGIN
  -- ── 안전장치 ──────────────────────────────────────────────────
  SELECT count(*) INTO n_crossing
  FROM graph_edges e
  JOIN graph_nodes a ON a.id = e.from_node_id
  JOIN graph_nodes b ON b.id = e.to_node_id
  WHERE (a.metadata ->> 'seed' IS NOT DISTINCT FROM 'graph-demo')
     <> (b.metadata ->> 'seed' IS NOT DISTINCT FROM 'graph-demo');
  IF n_crossing > 0 THEN
    RAISE EXCEPTION 'reset_graph_demo: seed 노드와 다른 노드를 잇는 엣지 %개가 있어 중단합니다(CASCADE로 지워질 수 있음).', n_crossing;
  END IF;

  SELECT count(*) INTO n_id_taken
  FROM graph_nodes
  WHERE id IN (o_yeoju, f_demo, f_hanwoo, f_yongin, f_anseong, v_feed, v_manure, w_consult)
    AND metadata ->> 'seed' IS DISTINCT FROM 'graph-demo';
  IF n_id_taken > 0 THEN
    RAISE EXCEPTION 'reset_graph_demo: seed용 고정 id를 다른 노드 %개가 쓰고 있어 중단합니다.', n_id_taken;
  END IF;

  -- ── 초기화 (이 seed가 넣은 것만, 엣지는 seed 노드끼리만 CASCADE) ──
  DELETE FROM graph_nodes WHERE metadata ->> 'seed' = 'graph-demo';
  GET DIAGNOSTICS n_del_nodes = ROW_COUNT;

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
    (v_feed,    o_yeoju,   'VISITED',   today_kst - interval '7 days' + interval '09:00', '{"purpose":"사료 납품"}'),
    (w_consult, o_yeoju,   'WORKED_AT', today_kst - interval '7 days' + interval '15:00', '{"task":"방역 컨설팅"}'),
    (v_feed,    f_demo,    'VISITED',   today_kst - interval '7 days' + interval '11:30', '{"purpose":"사료 납품","disinfected":"확인 안 됨"}'),
    (v_feed,    f_hanwoo,  'VISITED',   today_kst - interval '7 days' + interval '14:00', '{"purpose":"사료 납품"}'),
    (w_consult, f_yongin,  'WORKED_AT', today_kst - interval '5 days' + interval '10:00', '{"task":"방역 컨설팅"}'),
    (v_manure,  f_demo,    'VISITED',   today_kst - interval '3 days' + interval '16:00', '{"purpose":"분뇨 수거"}'),
    (v_manure,  f_anseong, 'VISITED',   today_kst - interval '3 days' + interval '17:30', '{"purpose":"분뇨 수거"}'),
    (v_feed,    f_anseong, 'VISITED',   today_kst - interval '20 days' + interval '09:00', '{"purpose":"사료 납품"}');

  SELECT count(*) INTO n_nodes FROM graph_nodes WHERE metadata ->> 'seed' = 'graph-demo';
  SELECT count(*) INTO n_edges
  FROM graph_edges e JOIN graph_nodes n ON n.id = e.from_node_id
  WHERE n.metadata ->> 'seed' = 'graph-demo';

  RETURN jsonb_build_object(
    'deleted_nodes', n_del_nodes,
    'nodes', n_nodes,
    'edges', n_edges,
    'confirmed_at', to_char((today_kst - interval '6 days') AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD'));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reset_graph_demo() FROM PUBLIC, anon, authenticated, service_role;
