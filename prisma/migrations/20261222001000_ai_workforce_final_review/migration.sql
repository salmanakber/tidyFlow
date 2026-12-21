-- Additive production-readiness protections. Existing rows are preserved.

ALTER TABLE "coowner_actions"
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_actions_company_id_idempotency_key_key"
  ON "coowner_actions"("company_id", "idempotency_key");

ALTER TABLE "coowner_approvals"
  ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMP(3);

UPDATE "coowner_approvals"
SET "expires_at" = "created_at" + INTERVAL '48 hours'
WHERE "expires_at" IS NULL;

ALTER TABLE "coowner_company_settings"
  ADD COLUMN IF NOT EXISTS "collaboration_paused" BOOLEAN NOT NULL DEFAULT false;
