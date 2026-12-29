-- Durable tracker status writes so a restart cannot drop a pending sheet update.
CREATE TABLE IF NOT EXISTS "sheet_status_writes" (
  "task_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sheet_status_writes_pkey" PRIMARY KEY ("task_id")
);

CREATE INDEX IF NOT EXISTS "sheet_status_writes_company_id_idx"
  ON "sheet_status_writes"("company_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sheet_status_writes_task_id_fkey'
  ) THEN
    ALTER TABLE "sheet_status_writes"
      ADD CONSTRAINT "sheet_status_writes_task_id_fkey"
      FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sheet_status_writes_company_id_fkey'
  ) THEN
    ALTER TABLE "sheet_status_writes"
      ADD CONSTRAINT "sheet_status_writes_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tidyflow') THEN
    ALTER TABLE "sheet_status_writes" OWNER TO tidyflow;
    GRANT ALL ON TABLE "sheet_status_writes" TO tidyflow;
  END IF;
END $$;
