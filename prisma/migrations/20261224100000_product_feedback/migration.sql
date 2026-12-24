CREATE TABLE "product_feedback" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" INTEGER NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "topic" TEXT NOT NULL CHECK ("topic" IN ('tidyflow', 'agent')),
  "rating" SMALLINT NOT NULL CHECK ("rating" BETWEEN 1 AND 5),
  "comment" VARCHAR(500),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submitted_on" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "product_feedback_company_id_user_id_submitted_on_key"
  ON "product_feedback"("company_id", "user_id", "submitted_on");
CREATE INDEX "product_feedback_user_id_idx" ON "product_feedback"("user_id");
