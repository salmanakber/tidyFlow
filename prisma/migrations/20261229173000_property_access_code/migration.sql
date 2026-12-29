-- Manual property access code. Additive only; encrypted at rest in access_code_enc.
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "access_code_enc" TEXT;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "access_note" TEXT;
