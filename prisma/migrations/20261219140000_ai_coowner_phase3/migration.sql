-- AI Workforce Phase 3 (additive): attention items and company briefing/alert settings.

CREATE TABLE IF NOT EXISTS "coowner_attention_items" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "agent_id" INTEGER,
  "kind" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'medium',
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "entity_type" TEXT,
  "entity_id" INTEGER,
  "dedupe_key" TEXT NOT NULL,
  "suggested_action" JSONB,
  "capability" TEXT,
  "permission_mode" TEXT,
  "notified_at" TIMESTAMP(3),
  "resolved_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_attention_items_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "coowner_attention_items_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_attention_items_company_id_dedupe_key_key"
  ON "coowner_attention_items"("company_id", "dedupe_key");
CREATE INDEX IF NOT EXISTS "coowner_attention_items_company_id_status_idx"
  ON "coowner_attention_items"("company_id", "status");
CREATE INDEX IF NOT EXISTS "coowner_attention_items_agent_id_status_idx"
  ON "coowner_attention_items"("agent_id", "status");

CREATE TABLE IF NOT EXISTS "coowner_company_settings" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "quiet_hours_start" TEXT NOT NULL DEFAULT '21:00',
  "quiet_hours_end" TEXT NOT NULL DEFAULT '07:00',
  "briefing_hour" INTEGER NOT NULL DEFAULT 7,
  "clock_in_grace_minutes" INTEGER NOT NULL DEFAULT 15,
  "followup_wait_minutes" INTEGER NOT NULL DEFAULT 45,
  "notify_in_app" BOOLEAN NOT NULL DEFAULT true,
  "notify_push" BOOLEAN NOT NULL DEFAULT true,
  "notify_email" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_company_settings_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_company_settings_company_id_key"
  ON "coowner_company_settings"("company_id");
