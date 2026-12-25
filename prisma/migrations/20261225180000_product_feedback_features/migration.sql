ALTER TABLE "product_feedback" DROP CONSTRAINT IF EXISTS "product_feedback_topic_check";
ALTER TABLE "product_feedback"
  ADD CONSTRAINT "product_feedback_topic_check"
  CHECK ("topic" IN ('tidyflow', 'agent', 'agents', 'jobs', 'schedule', 'bookings', 'properties', 'invoices'));

DROP INDEX IF EXISTS "product_feedback_company_id_user_id_submitted_on_key";
CREATE UNIQUE INDEX IF NOT EXISTS "product_feedback_company_id_user_id_topic_submitted_on_key"
  ON "product_feedback"("company_id", "user_id", "topic", "submitted_on");
CREATE INDEX IF NOT EXISTS "product_feedback_topic_created_at_idx"
  ON "product_feedback"("topic", "created_at");
