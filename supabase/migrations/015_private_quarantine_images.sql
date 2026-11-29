-- ============================================================
-- 015 quarantine-images 버킷을 비공개로 (Codex 검수 #1, 2026-11-29)
--
-- 공개 버킷이라 경로(사용자 id + 시각)만 알면 누구나 방역 사진을 볼 수 있었다.
-- 비공개로 바꾸면
--   화면 : 앱이 본인 폴더 객체의 서명 URL(10분, PDF는 1시간)을 받아 보여 준다(src/lib/storage-image.ts).
--          서명은 000의 quarantine_images_select_own 정책(본인 폴더만 SELECT)을 따른다.
--   서버 : ai-assist·analyze-snapshot은 본인 폴더인지 확인한 뒤 secret 키로 저장소에서 직접 받는다
--          (_shared/storage-download.ts).
--   DB   : 새 기록은 image_url에 저장소 경로("{userId}/….jpg")를 저장한다. 예전 기록의 공개 URL 값은 바꾸지 않는다.
--          기록 확인 코드(tx_hash)가 image_url 문자열로 계산돼 있어서, 값을 바꾸면 확인서의 일치 확인이 깨진다.
--          앱과 함수는 예전 공개 URL에서도 경로를 뽑아 쓴다(_shared/storage-ref.ts).
-- 적용 순서: 함수 배포 → 앱 배포(서명 URL로 보여 주는 번들) 운영 확인 → 이 migration.
--   앱보다 먼저 적용하면 예전 번들이 공개 URL로 사진을 불러오다 깨진다.
-- 되돌리기: UPDATE storage.buckets SET public = true WHERE id = 'quarantine-images';
-- 다시 실행해도 된다.
-- ============================================================

UPDATE storage.buckets SET public = false WHERE id = 'quarantine-images';
