-- One open Gemini Live voice session per meeting. Additive only.

CREATE TABLE IF NOT EXISTS "coowner_meeting_voice_sessions" (
  "id" SERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "meeting_id" INTEGER NOT NULL,
  "agent_id" INTEGER,
  "client_key" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "model" TEXT,
  "close_reason" TEXT,
  "input_tokens" INTEGER NOT NULL DEFAULT 0,
  "output_tokens" INTEGER NOT NULL DEFAULT 0,
  "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_beat_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_at" TIMESTAMP(3),
  CONSTRAINT "coowner_meeting_voice_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "coowner_meeting_voice_sessions_meeting_id_status_idx"
  ON "coowner_meeting_voice_sessions"("meeting_id", "status");

CREATE INDEX IF NOT EXISTS "coowner_meeting_voice_sessions_company_id_opened_at_idx"
  ON "coowner_meeting_voice_sessions"("company_id", "opened_at");

ALTER TABLE "coowner_meeting_voice_sessions"
  DROP CONSTRAINT IF EXISTS "coowner_meeting_voice_sessions_company_id_fkey";
ALTER TABLE "coowner_meeting_voice_sessions"
  ADD CONSTRAINT "coowner_meeting_voice_sessions_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coowner_meeting_voice_sessions"
  DROP CONSTRAINT IF EXISTS "coowner_meeting_voice_sessions_meeting_id_fkey";
ALTER TABLE "coowner_meeting_voice_sessions"
  ADD CONSTRAINT "coowner_meeting_voice_sessions_meeting_id_fkey"
  FOREIGN KEY ("meeting_id") REFERENCES "coowner_meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_meeting_voice_sessions_one_open_idx"
  ON "coowner_meeting_voice_sessions"("meeting_id")
  WHERE "status" = 'open';
