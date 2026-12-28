-- Backward-compatible cleaner compensation, manual time, GPS verification, and audit fields.
-- Existing rows keep current salary types and historical pay; new columns are nullable or defaulted.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_per_visit_rate" DECIMAL(10, 2);

ALTER TABLE "task_assignments" ADD COLUMN IF NOT EXISTS "pay_type" TEXT;
ALTER TABLE "task_assignments" ADD COLUMN IF NOT EXISTS "pay_rate" DECIMAL(10, 2);
ALTER TABLE "task_assignments" ADD COLUMN IF NOT EXISTS "pay_rate_overridden" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "task_assignments" ADD COLUMN IF NOT EXISTS "visit_earning" DECIMAL(10, 2);
ALTER TABLE "task_assignments" ADD COLUMN IF NOT EXISTS "visit_earning_logged_at" TIMESTAMP(3);
ALTER TABLE "task_assignments" ADD COLUMN IF NOT EXISTS "start_verification_status" TEXT;
ALTER TABLE "task_assignments" ADD COLUMN IF NOT EXISTS "end_verification_status" TEXT;

CREATE INDEX IF NOT EXISTS "task_assignments_visit_earning_logged_at_idx"
  ON "task_assignments"("visit_earning_logged_at");

CREATE TABLE IF NOT EXISTS "manual_time_entries" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "assignment_id" INTEGER NOT NULL,
  "requester_id" INTEGER NOT NULL,
  "proposed_started_at" TIMESTAMP(3) NOT NULL,
  "proposed_ended_at" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "original_started_at" TIMESTAMP(3),
  "original_ended_at" TIMESTAMP(3),
  "original_duration_minutes" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reviewed_by_id" INTEGER,
  "reviewed_at" TIMESTAMP(3),
  "review_note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "manual_time_entries_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "manual_time_entries_assignment_id_fkey"
    FOREIGN KEY ("assignment_id") REFERENCES "task_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "manual_time_entries_requester_id_fkey"
    FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "manual_time_entries_reviewed_by_id_fkey"
    FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "manual_time_entries_company_id_status_idx"
  ON "manual_time_entries"("company_id", "status");
CREATE INDEX IF NOT EXISTS "manual_time_entries_assignment_id_idx"
  ON "manual_time_entries"("assignment_id");
CREATE INDEX IF NOT EXISTS "manual_time_entries_requester_id_idx"
  ON "manual_time_entries"("requester_id");

CREATE TABLE IF NOT EXISTS "time_audit_events" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "assignment_id" INTEGER NOT NULL,
  "actor_id" INTEGER NOT NULL,
  "event_type" TEXT NOT NULL,
  "original_started_at" TIMESTAMP(3),
  "original_ended_at" TIMESTAMP(3),
  "original_duration_minutes" INTEGER,
  "new_started_at" TIMESTAMP(3),
  "new_ended_at" TIMESTAMP(3),
  "new_duration_minutes" INTEGER,
  "reason" TEXT,
  "review_note" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "time_audit_events_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "time_audit_events_assignment_id_fkey"
    FOREIGN KEY ("assignment_id") REFERENCES "task_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "time_audit_events_actor_id_fkey"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "time_audit_events_company_id_created_at_idx"
  ON "time_audit_events"("company_id", "created_at");
CREATE INDEX IF NOT EXISTS "time_audit_events_assignment_id_idx"
  ON "time_audit_events"("assignment_id");
