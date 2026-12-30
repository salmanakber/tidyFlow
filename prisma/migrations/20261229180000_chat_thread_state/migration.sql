-- Per-user chat archive. Hides a thread for one person; other participants keep it.
CREATE TABLE IF NOT EXISTS "chat_thread_states" (
  "id" SERIAL PRIMARY KEY,
  "user_id" INTEGER NOT NULL,
  "task_id" INTEGER NOT NULL,
  "archived_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "chat_thread_states_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chat_thread_states_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "chat_thread_states_user_id_task_id_key"
  ON "chat_thread_states"("user_id", "task_id");

CREATE INDEX IF NOT EXISTS "chat_thread_states_user_id_archived_at_idx"
  ON "chat_thread_states"("user_id", "archived_at");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tidyflow') THEN
    ALTER TABLE "chat_thread_states" OWNER TO tidyflow;
    ALTER SEQUENCE "chat_thread_states_id_seq" OWNER TO tidyflow;
    GRANT ALL ON TABLE "chat_thread_states" TO tidyflow;
    GRANT USAGE, SELECT, UPDATE ON SEQUENCE "chat_thread_states_id_seq" TO tidyflow;
  END IF;
END $$;
