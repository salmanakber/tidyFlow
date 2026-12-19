-- Additive avatar settings for AI Workforce agents. voice_id already exists and stays nullable.

ALTER TABLE "coowner_agents"
  ADD COLUMN IF NOT EXISTS "avatar_type" TEXT NOT NULL DEFAULT 'orb',
  ADD COLUMN IF NOT EXISTS "avatar_ref" TEXT,
  ADD COLUMN IF NOT EXISTS "avatar_options" JSONB,
  ADD COLUMN IF NOT EXISTS "read_aloud_default" BOOLEAN NOT NULL DEFAULT false;
