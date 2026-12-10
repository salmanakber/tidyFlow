-- Google Calendar event id for a scheduled task (cleared when the event is removed)
ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "google_calendar_event_id" TEXT;
