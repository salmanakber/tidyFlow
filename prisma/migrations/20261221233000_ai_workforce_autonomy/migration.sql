-- Additive AI Workforce autonomy tables and settings.
-- Safe to run on an existing production database.

ALTER TABLE "coowner_company_settings"
  ADD COLUMN IF NOT EXISTS "autonomous_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "background_ai_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "notify_sms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "daily_analysis_limit" INTEGER NOT NULL DEFAULT 4;

ALTER TABLE "coowner_meetings"
  ADD COLUMN IF NOT EXISTS "summary" TEXT,
  ADD COLUMN IF NOT EXISTS "decisions" JSONB,
  ADD COLUMN IF NOT EXISTS "action_items" JSONB;

CREATE TABLE IF NOT EXISTS "coowner_leases" (
  "key" TEXT NOT NULL,
  "owner" TEXT NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coowner_leases_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "coowner_jobs" (
  "id" SERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "dedupe_key" TEXT NOT NULL,
  "payload" JSONB,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "run_after" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "locked_by" TEXT,
  "locked_until" TIMESTAMP(3),
  "last_error" TEXT,
  "started_at" TIMESTAMP(3),
  "finished_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coowner_jobs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_jobs_company_id_dedupe_key_key" ON "coowner_jobs"("company_id", "dedupe_key");
CREATE INDEX IF NOT EXISTS "coowner_jobs_status_run_after_idx" ON "coowner_jobs"("status", "run_after");
CREATE INDEX IF NOT EXISTS "coowner_jobs_company_id_status_idx" ON "coowner_jobs"("company_id", "status");

CREATE TABLE IF NOT EXISTS "coowner_work_items" (
  "id" SERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "agent_id" INTEGER,
  "parent_id" INTEGER,
  "kind" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'medium',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "entity_type" TEXT,
  "entity_id" INTEGER,
  "dedupe_key" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'rule',
  "plan" JSONB,
  "related_records" JSONB,
  "approval_required" BOOLEAN NOT NULL DEFAULT false,
  "depends_on" JSONB,
  "due_at" TIMESTAMP(3),
  "history" JSONB,
  "outcome" TEXT,
  "decision_note" TEXT,
  "evidence" JSONB,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "verify_kind" TEXT,
  "verify_after" TIMESTAMP(3),
  "completed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coowner_work_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_work_items_company_id_dedupe_key_key" ON "coowner_work_items"("company_id", "dedupe_key");
CREATE INDEX IF NOT EXISTS "coowner_work_items_company_id_status_idx" ON "coowner_work_items"("company_id", "status");
CREATE INDEX IF NOT EXISTS "coowner_work_items_agent_id_status_idx" ON "coowner_work_items"("agent_id", "status");
CREATE INDEX IF NOT EXISTS "coowner_work_items_company_id_verify_after_idx" ON "coowner_work_items"("company_id", "verify_after");

CREATE TABLE IF NOT EXISTS "coowner_memories" (
  "id" SERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "agent_id" INTEGER,
  "role" TEXT,
  "kind" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'system',
  "status" TEXT NOT NULL DEFAULT 'active',
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coowner_memories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_memories_company_id_kind_key_key" ON "coowner_memories"("company_id", "kind", "key");
CREATE INDEX IF NOT EXISTS "coowner_memories_company_id_status_idx" ON "coowner_memories"("company_id", "status");
CREATE INDEX IF NOT EXISTS "coowner_memories_agent_id_status_idx" ON "coowner_memories"("agent_id", "status");

CREATE TABLE IF NOT EXISTS "coowner_collabs" (
  "id" SERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "from_agent_id" INTEGER NOT NULL,
  "to_agent_id" INTEGER NOT NULL,
  "work_item_id" INTEGER,
  "kind" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "response" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "hop" INTEGER NOT NULL DEFAULT 1,
  "correlation_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "answered_at" TIMESTAMP(3),
  CONSTRAINT "coowner_collabs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "coowner_collabs_company_id_status_idx" ON "coowner_collabs"("company_id", "status");
CREATE INDEX IF NOT EXISTS "coowner_collabs_to_agent_id_status_idx" ON "coowner_collabs"("to_agent_id", "status");
CREATE INDEX IF NOT EXISTS "coowner_collabs_correlation_id_idx" ON "coowner_collabs"("correlation_id");

CREATE TABLE IF NOT EXISTS "coowner_notices" (
  "id" SERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "dedupe_key" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "entity_type" TEXT,
  "entity_id" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "channels" JSONB,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_retry_at" TIMESTAMP(3),
  "delivered_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coowner_notices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_notices_company_id_dedupe_key_key" ON "coowner_notices"("company_id", "dedupe_key");
CREATE INDEX IF NOT EXISTS "coowner_notices_company_id_status_next_retry_at_idx" ON "coowner_notices"("company_id", "status", "next_retry_at");

CREATE TABLE IF NOT EXISTS "coowner_execution_logs" (
  "id" SERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "job_id" INTEGER,
  "work_item_id" INTEGER,
  "agent_id" INTEGER,
  "event" TEXT NOT NULL,
  "detail" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_execution_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "coowner_execution_logs_company_id_created_at_idx" ON "coowner_execution_logs"("company_id", "created_at");
CREATE INDEX IF NOT EXISTS "coowner_execution_logs_job_id_idx" ON "coowner_execution_logs"("job_id");

ALTER TABLE "coowner_jobs" DROP CONSTRAINT IF EXISTS "coowner_jobs_company_id_fkey";
ALTER TABLE "coowner_jobs" ADD CONSTRAINT "coowner_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coowner_work_items" DROP CONSTRAINT IF EXISTS "coowner_work_items_company_id_fkey";
ALTER TABLE "coowner_work_items" ADD CONSTRAINT "coowner_work_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coowner_work_items" DROP CONSTRAINT IF EXISTS "coowner_work_items_agent_id_fkey";
ALTER TABLE "coowner_work_items" ADD CONSTRAINT "coowner_work_items_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coowner_memories" DROP CONSTRAINT IF EXISTS "coowner_memories_company_id_fkey";
ALTER TABLE "coowner_memories" ADD CONSTRAINT "coowner_memories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coowner_memories" DROP CONSTRAINT IF EXISTS "coowner_memories_agent_id_fkey";
ALTER TABLE "coowner_memories" ADD CONSTRAINT "coowner_memories_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coowner_collabs" DROP CONSTRAINT IF EXISTS "coowner_collabs_company_id_fkey";
ALTER TABLE "coowner_collabs" ADD CONSTRAINT "coowner_collabs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coowner_collabs" DROP CONSTRAINT IF EXISTS "coowner_collabs_from_agent_id_fkey";
ALTER TABLE "coowner_collabs" ADD CONSTRAINT "coowner_collabs_from_agent_id_fkey" FOREIGN KEY ("from_agent_id") REFERENCES "coowner_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coowner_collabs" DROP CONSTRAINT IF EXISTS "coowner_collabs_to_agent_id_fkey";
ALTER TABLE "coowner_collabs" ADD CONSTRAINT "coowner_collabs_to_agent_id_fkey" FOREIGN KEY ("to_agent_id") REFERENCES "coowner_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coowner_notices" DROP CONSTRAINT IF EXISTS "coowner_notices_company_id_fkey";
ALTER TABLE "coowner_notices" ADD CONSTRAINT "coowner_notices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coowner_execution_logs" DROP CONSTRAINT IF EXISTS "coowner_execution_logs_company_id_fkey";
ALTER TABLE "coowner_execution_logs" ADD CONSTRAINT "coowner_execution_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
