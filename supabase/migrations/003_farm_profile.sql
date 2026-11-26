-- Farm profile fields added to profiles table
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS farm_types      text[]  DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS livestock_count integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cctv_barn_count integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS farm_setup_done boolean DEFAULT false;
