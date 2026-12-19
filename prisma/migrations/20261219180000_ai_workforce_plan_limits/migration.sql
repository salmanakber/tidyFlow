-- AI Workforce plan limits + default company access for Standard/Premium
ALTER TABLE "subscription_plan_limits"
  ADD COLUMN IF NOT EXISTS "ai_workforce_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "max_ai_agents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "ai_workforce_credits" INTEGER NOT NULL DEFAULT 0;

UPDATE "subscription_plan_limits"
SET
  "ai_workforce_enabled" = true,
  "max_ai_agents" = 3,
  "ai_workforce_credits" = 10000
WHERE "tier" = 'STANDARD';

UPDATE "subscription_plan_limits"
SET
  "ai_workforce_enabled" = true,
  "max_ai_agents" = 5,
  "ai_workforce_credits" = 25000
WHERE "tier" = 'PREMIUM';

UPDATE "subscription_plan_limits"
SET
  "ai_workforce_enabled" = false,
  "max_ai_agents" = 0,
  "ai_workforce_credits" = 0
WHERE "tier" = 'STARTUP';

ALTER TABLE "companies" ALTER COLUMN "ai_coowner_enabled" SET DEFAULT true;

UPDATE "companies"
SET "ai_coowner_enabled" = true
WHERE "plan_tier" IN ('STANDARD', 'PREMIUM');
