-- AI Workforce meetings and scheduled standup invites.

ALTER TABLE "coowner_company_settings"
  ADD COLUMN IF NOT EXISTS "meeting_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "meeting_time" TEXT NOT NULL DEFAULT '09:00',
  ADD COLUMN IF NOT EXISTS "meeting_notify_email" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "meeting_notify_sms" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "last_meeting_invite_date" TEXT;

CREATE TABLE IF NOT EXISTS "coowner_meetings" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "host_user_id" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'live',
  "kind" TEXT NOT NULL DEFAULT 'instant',
  "title" TEXT,
  "offer_email" BOOLEAN NOT NULL DEFAULT false,
  "report_email_sent_at" TIMESTAMP(3),
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ended_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "coowner_meeting_messages" (
  "id" SERIAL PRIMARY KEY,
  "meeting_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "speaker_kind" TEXT NOT NULL,
  "agent_id" INTEGER,
  "content" TEXT NOT NULL,
  "input_mode" TEXT NOT NULL DEFAULT 'text',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "coowner_meetings_company_id_status_idx" ON "coowner_meetings"("company_id", "status");
CREATE INDEX IF NOT EXISTS "coowner_meetings_host_user_id_idx" ON "coowner_meetings"("host_user_id");
CREATE INDEX IF NOT EXISTS "coowner_meeting_messages_meeting_id_idx" ON "coowner_meeting_messages"("meeting_id");
CREATE INDEX IF NOT EXISTS "coowner_meeting_messages_company_id_idx" ON "coowner_meeting_messages"("company_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'coowner_meetings_company_id_fkey'
  ) THEN
    ALTER TABLE "coowner_meetings"
      ADD CONSTRAINT "coowner_meetings_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'coowner_meetings_host_user_id_fkey'
  ) THEN
    ALTER TABLE "coowner_meetings"
      ADD CONSTRAINT "coowner_meetings_host_user_id_fkey"
      FOREIGN KEY ("host_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'coowner_meeting_messages_meeting_id_fkey'
  ) THEN
    ALTER TABLE "coowner_meeting_messages"
      ADD CONSTRAINT "coowner_meeting_messages_meeting_id_fkey"
      FOREIGN KEY ("meeting_id") REFERENCES "coowner_meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'coowner_meeting_messages_agent_id_fkey'
  ) THEN
    ALTER TABLE "coowner_meeting_messages"
      ADD CONSTRAINT "coowner_meeting_messages_agent_id_fkey"
      FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
