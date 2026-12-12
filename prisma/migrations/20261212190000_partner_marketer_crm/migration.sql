-- Marketer CRM, progress reports, assets, payout requests, link click funnel

ALTER TABLE "partners"
  ADD COLUMN IF NOT EXISTS "link_clicks" INTEGER NOT NULL DEFAULT 0;

DO $$ BEGIN
  CREATE TYPE "PartnerLeadStage" AS ENUM ('NEW', 'CONTACTED', 'DEMO', 'TRIAL', 'WON', 'LOST');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "PartnerLeadSource" AS ENUM ('LINKEDIN', 'COLD_EMAIL', 'EVENT', 'PARTNER_SITE', 'REFERRAL', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "PartnerLeadActivityType" AS ENUM ('CALL', 'EMAIL', 'MEETING', 'NOTE', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "PartnerProgressStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'REVIEWED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "PartnerPayoutRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'PAID');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "partner_leads" (
  "id" SERIAL PRIMARY KEY,
  "partner_id" INTEGER NOT NULL REFERENCES "partners"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "company_name" TEXT,
  "stage" "PartnerLeadStage" NOT NULL DEFAULT 'NEW',
  "source" "PartnerLeadSource" NOT NULL DEFAULT 'OTHER',
  "notes" TEXT,
  "next_follow_up_at" TIMESTAMP(3),
  "estimated_value" DECIMAL(12,2),
  "lost_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "partner_leads_partner_id_idx" ON "partner_leads"("partner_id");
CREATE INDEX IF NOT EXISTS "partner_leads_partner_id_stage_idx" ON "partner_leads"("partner_id", "stage");
CREATE INDEX IF NOT EXISTS "partner_leads_partner_id_next_follow_up_at_idx" ON "partner_leads"("partner_id", "next_follow_up_at");

CREATE TABLE IF NOT EXISTS "partner_lead_activities" (
  "id" SERIAL PRIMARY KEY,
  "lead_id" INTEGER NOT NULL REFERENCES "partner_leads"("id") ON DELETE CASCADE,
  "type" "PartnerLeadActivityType" NOT NULL DEFAULT 'NOTE',
  "summary" TEXT NOT NULL,
  "detail" TEXT,
  "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "partner_lead_activities_lead_id_idx" ON "partner_lead_activities"("lead_id");
CREATE INDEX IF NOT EXISTS "partner_lead_activities_occurred_at_idx" ON "partner_lead_activities"("occurred_at");

CREATE TABLE IF NOT EXISTS "partner_progress_reports" (
  "id" SERIAL PRIMARY KEY,
  "partner_id" INTEGER NOT NULL REFERENCES "partners"("id") ON DELETE CASCADE,
  "week_start" TIMESTAMP(3) NOT NULL,
  "week_end" TIMESTAMP(3) NOT NULL,
  "target_leads" INTEGER NOT NULL DEFAULT 0,
  "target_demos" INTEGER NOT NULL DEFAULT 0,
  "target_wins" INTEGER NOT NULL DEFAULT 0,
  "actual_leads" INTEGER NOT NULL DEFAULT 0,
  "actual_demos" INTEGER NOT NULL DEFAULT 0,
  "actual_wins" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "blockers" TEXT,
  "status" "PartnerProgressStatus" NOT NULL DEFAULT 'SUBMITTED',
  "admin_feedback" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "reviewed_by_user_id" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "partner_progress_reports_partner_id_week_start_key"
  ON "partner_progress_reports"("partner_id", "week_start");
CREATE INDEX IF NOT EXISTS "partner_progress_reports_partner_id_idx" ON "partner_progress_reports"("partner_id");
CREATE INDEX IF NOT EXISTS "partner_progress_reports_status_idx" ON "partner_progress_reports"("status");

CREATE TABLE IF NOT EXISTS "partner_marketing_assets" (
  "id" SERIAL PRIMARY KEY,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "url" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'pitch',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "partner_marketing_assets_is_active_idx" ON "partner_marketing_assets"("is_active");

CREATE TABLE IF NOT EXISTS "partner_payout_requests" (
  "id" SERIAL PRIMARY KEY,
  "partner_id" INTEGER NOT NULL REFERENCES "partners"("id") ON DELETE CASCADE,
  "amount" DECIMAL(12,2) NOT NULL,
  "status" "PartnerPayoutRequestStatus" NOT NULL DEFAULT 'PENDING',
  "note" TEXT,
  "admin_note" TEXT,
  "payout_id" INTEGER,
  "reviewed_at" TIMESTAMP(3),
  "reviewed_by_user_id" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "partner_payout_requests_partner_id_idx" ON "partner_payout_requests"("partner_id");
CREATE INDEX IF NOT EXISTS "partner_payout_requests_status_idx" ON "partner_payout_requests"("status");
