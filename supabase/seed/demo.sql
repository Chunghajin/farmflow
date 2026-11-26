-- 평가용 데모 계정 샘플 데이터
--
-- 사용법
--   1. 앱 회원가입(또는 대시보드 Authentication)으로 데모 계정을 만든다.
--      아이디 형식으로 가입하면 이메일은 `<아이디>@farmflow.local`이 된다.
--   2. Authentication > Users에서 그 사용자의 UUID를 복사해 아래 demo_user에 넣는다.
--   3. 대시보드 SQL Editor(또는 psql)에서 이 파일 전체를 실행한다.
--   4. src/lib/demo-account.ts에 아이디·비밀번호를 채운다.
--
-- 여러 번 실행해도 된다. 실행할 때마다 demo_user 한 명의 barns·records(첨부 포함)를 지우고 새로 넣는다.
-- 다른 사용자의 데이터는 건드리지 않는다. 기록 날짜는 실행 시점 기준 최근 7일(한국 날짜)로 만들어진다.
--
-- ※ 평가 문항 q03("이번 주에 출입 차량 소독 기록이 빠진 날 있어?")의 정답 기준
--   차량(출입 차량 소독) 기록은 최근 7일 중 "실행일 기준 3일 전" 하루만 일부러 넣지 않는다.
--   예) 2026-11-27(금)에 실행 → 2026-11-24(화)만 차량 기록 없음
--   정답 날짜는 실행 끝에 NOTICE로 출력된다. 평가 직전에 실행하고, 날짜가 바뀌면 다시 실행할 것.

DO $$
DECLARE
  demo_user  uuid := '00000000-0000-0000-0000-000000000000';  -- ← 데모 계정 UUID로 바꿀 것
  barn_cow   uuid := gen_random_uuid();
  barn_pig   uuid := gen_random_uuid();
  -- 오늘 00:00(KST). 기록 시각은 "N일 전 + 하루 중 시각"으로 정해 한국 날짜가 어긋나지 않게 한다
  today_kst  timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Seoul')) AT TIME ZONE 'Asia/Seoul';
  now_min    timestamptz := date_trunc('minute', now());   -- 오늘 기록이 미래 시각이 되지 않게 상한
  no_vehicle_day int := 3;                                  -- q03 정답: 차량 기록을 뺄 날(실행일 기준 N일 전)
  d          int;
BEGIN
  IF demo_user = '00000000-0000-0000-0000-000000000000' THEN
    RAISE EXCEPTION 'demo_user를 데모 계정 UUID로 바꾼 뒤 실행하세요.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = demo_user) THEN
    RAISE EXCEPTION 'auth.users에 % 사용자가 없습니다.', demo_user;
  END IF;

  -- ── 초기화 (demo_user 것만) ─────────────────────────────────
  DELETE FROM records WHERE user_id = demo_user;   -- attachments는 ON DELETE CASCADE
  DELETE FROM barns   WHERE user_id = demo_user;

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
  -- d = 0(오늘) ~ 6(6일 전)
  FOR d IN 0..6 LOOP
    -- 매일: 소독(축사 번갈아) 07:30, 가축 건강 점검 08:00
    INSERT INTO records (user_id, barn_id, type, title, created_at, form_data) VALUES
    (demo_user, CASE WHEN d % 2 = 0 THEN barn_cow ELSE barn_pig END, '소독', '축사 내부 분무 소독',
     LEAST(today_kst - make_interval(days => d) + interval '07:30', now_min),
     jsonb_build_object(
       'barnName', CASE WHEN d % 2 = 0 THEN '1번 한우동' ELSE '2번 돈사' END,
       'barnKind', CASE WHEN d % 2 = 0 THEN '소' ELSE '돼지' END,
       'disinfectTarget', '축사 내부 분무 소독',
       'method', '분무', 'chemical', '버콘S', 'concentration', '1:200',
       'amount', '20L', 'area', CASE WHEN d % 2 = 0 THEN '약 300㎡' ELSE '약 450㎡' END,
       'performer', '데모 농장주', 'notes', '')),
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

  -- recDate/recTime(방역일지 표시용) 채우기: 앱이 쓰는 ko-KR 형식에 가깝게
  UPDATE records SET form_data = form_data || jsonb_build_object(
      'recDate', to_char(created_at AT TIME ZONE 'Asia/Seoul', 'YYYY. FMMM. FMDD.'),
      'recTime', to_char(created_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI'))
  WHERE user_id = demo_user;

  -- 위·변조 증빙 해시: 앱(db.ts computeTxHash)과 같은 공식 sha256("id|created_at|image_url")
  -- created_at 문자열은 PostgREST 응답 형식(UTC, +00:00)에 맞춘다
  UPDATE records SET tx_hash = encode(sha256(convert_to(
      id::text || '|' ||
      to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"') || '|' ||
      coalesce(image_url, ''), 'UTF8')), 'hex')
  WHERE user_id = demo_user;

  -- 축사 마지막 소독 시각
  UPDATE barns b SET last_clean_at = (
    SELECT max(r.created_at) FROM records r WHERE r.barn_id = b.id AND r.type = '소독')
  WHERE b.user_id = demo_user;

  RAISE NOTICE '데모 데이터 생성 완료: 축사 2개, 기록 %건',
    (SELECT count(*) FROM records WHERE user_id = demo_user);
  RAISE NOTICE 'q03 정답: 차량 기록이 없는 날 = % (실행일 기준 %일 전, KST)',
    to_char((today_kst - make_interval(days => no_vehicle_day)) AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD'),
    no_vehicle_day;
END $$;
