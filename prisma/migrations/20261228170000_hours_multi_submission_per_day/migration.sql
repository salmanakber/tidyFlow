-- Allow a new hours log after earlier hours on the same day were locked into payroll.
DROP INDEX IF EXISTS "working_hours_submissions_user_id_date_key";
CREATE INDEX IF NOT EXISTS "working_hours_submissions_user_id_date_idx"
  ON "working_hours_submissions"("user_id", "date");
