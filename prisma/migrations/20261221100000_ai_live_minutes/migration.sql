-- Monthly live call and meeting minutes for AI Workforce
ALTER TABLE "subscription_plan_limits"
  ADD COLUMN IF NOT EXISTS "ai_workforce_live_minutes" INTEGER NOT NULL DEFAULT 0;

UPDATE "subscription_plan_limits"
SET "ai_workforce_live_minutes" = 120
WHERE "tier" = 'STANDARD';

UPDATE "subscription_plan_limits"
SET "ai_workforce_live_minutes" = 300
WHERE "tier" = 'PREMIUM';

UPDATE "subscription_plan_limits"
SET "ai_workforce_live_minutes" = 0
WHERE "tier" = 'STARTUP';

ALTER TABLE "companies"
  ADD COLUMN IF NOT EXISTS "ai_live_extra_seconds" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "coowner_live_months" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "month_key" TEXT NOT NULL,
  "seconds_used" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_live_months_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_live_months_company_id_month_key_key"
  ON "coowner_live_months"("company_id", "month_key");

CREATE TABLE IF NOT EXISTS "coowner_live_sessions" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "user_id" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "ref_id" INTEGER,
  "seconds" INTEGER NOT NULL DEFAULT 0,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_beat_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ended_at" TIMESTAMP(3),
  CONSTRAINT "coowner_live_sessions_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "coowner_live_sessions_company_id_ended_at_idx"
  ON "coowner_live_sessions"("company_id", "ended_at");

CREATE TABLE IF NOT EXISTS "coowner_live_minute_purchases" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "minutes" INTEGER NOT NULL,
  "stripe_session_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'paid',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_live_minute_purchases_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_live_minute_purchases_stripe_session_id_key"
  ON "coowner_live_minute_purchases"("stripe_session_id");

CREATE INDEX IF NOT EXISTS "coowner_live_minute_purchases_company_id_idx"
  ON "coowner_live_minute_purchases"("company_id");
