-- barns 테이블 RLS (이미 테이블이 있다고 가정, 없으면 CREATE도 포함)
CREATE TABLE IF NOT EXISTS barns (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  kind         text NOT NULL DEFAULT '소',
  head_count   integer DEFAULT 0,
  status       text DEFAULT 'safe' CHECK (status IN ('safe', 'due', 'alert')),
  last_clean_at timestamptz,
  created_at   timestamptz DEFAULT now()
);

ALTER TABLE barns ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'barns' AND policyname = 'barns_owner'
  ) THEN
    CREATE POLICY barns_owner ON barns
      FOR ALL USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;
