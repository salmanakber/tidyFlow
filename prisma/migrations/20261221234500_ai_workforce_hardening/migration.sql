-- Keep existing companies from starting autonomous work after deploy.
-- Additive only. Existing operational data is preserved.

ALTER TABLE "coowner_company_settings"
  ALTER COLUMN "autonomous_enabled" SET DEFAULT false,
  ALTER COLUMN "background_ai_enabled" SET DEFAULT false,
  ADD COLUMN IF NOT EXISTS "emergency_paused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "meeting_voice_paused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "pause_reason" TEXT;

UPDATE "coowner_company_settings"
SET
  "autonomous_enabled" = false,
  "background_ai_enabled" = false
WHERE "autonomous_enabled" = true
   OR "background_ai_enabled" = true;

CREATE INDEX IF NOT EXISTS "coowner_work_items_company_id_parent_id_idx"
  ON "coowner_work_items"("company_id", "parent_id");
