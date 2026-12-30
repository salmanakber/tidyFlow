-- Additive break labels. Existing assignment break columns stay unchanged.
CREATE TABLE IF NOT EXISTS "task_breaks" (
  "id" SERIAL PRIMARY KEY,
  "assignment_id" INTEGER NOT NULL,
  "tag" TEXT,
  "started_at" TIMESTAMP(3) NOT NULL,
  "ended_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "task_breaks_assignment_id_fkey"
    FOREIGN KEY ("assignment_id") REFERENCES "task_assignments"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "task_breaks_assignment_id_idx"
  ON "task_breaks"("assignment_id");

CREATE UNIQUE INDEX IF NOT EXISTS "task_breaks_assignment_id_started_at_key"
  ON "task_breaks"("assignment_id", "started_at");

CREATE UNIQUE INDEX IF NOT EXISTS "task_breaks_one_open_per_assignment_idx"
  ON "task_breaks"("assignment_id")
  WHERE "ended_at" IS NULL;

-- Match ownership/grants used by the rest of the production schema.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tidyflow') THEN
    ALTER TABLE "task_breaks" OWNER TO tidyflow;
    ALTER SEQUENCE "task_breaks_id_seq" OWNER TO tidyflow;
    GRANT ALL ON TABLE "task_breaks" TO tidyflow;
    GRANT USAGE, SELECT, UPDATE ON SEQUENCE "task_breaks_id_seq" TO tidyflow;
  END IF;
END $$;
