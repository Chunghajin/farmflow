-- 공지사항 스크래퍼 중복 방지용 source_url 컬럼 추가
ALTER TABLE notices
  ADD COLUMN IF NOT EXISTS source_url text UNIQUE;
