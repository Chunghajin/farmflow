-- 방역 기록별 영수증/증빙 자료 첨부 테이블
CREATE TABLE IF NOT EXISTS attachments (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id   uuid        NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  user_id     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  url         text        NOT NULL,
  label       text        NOT NULL DEFAULT '영수증',
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "owner_all" ON attachments
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS attachments_record_id_idx ON attachments(record_id);
