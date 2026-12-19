-- AI Workforce foundation (additive). Reverse by dropping the new tables/column.
-- Phone/voice columns are reserved and unused in v1.

ALTER TABLE "companies"
  ADD COLUMN IF NOT EXISTS "ai_coowner_enabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "coowner_agents" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'operations',
  "role_prompt" TEXT,
  "color_palette" JSONB NOT NULL,
  "avatar_url" TEXT,
  "tone" TEXT NOT NULL DEFAULT 'professional',
  "status" TEXT NOT NULL DEFAULT 'active',
  "model_tier" TEXT NOT NULL DEFAULT 'lite',
  "monthly_budget_cents" INTEGER NOT NULL DEFAULT 500,
  "monthly_credit_limit" INTEGER NOT NULL DEFAULT 10000,
  "authority_preset" TEXT NOT NULL DEFAULT 'balanced',
  "default_channel" TEXT NOT NULL DEFAULT 'chat',
  "phone_number" TEXT,
  "phone_status" TEXT NOT NULL DEFAULT 'none',
  "phone_provider_ref" TEXT,
  "voice_id" TEXT,
  "voice_language" TEXT,
  "greeting_audio_url" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_agents_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "coowner_agents_company_id_idx" ON "coowner_agents"("company_id");
CREATE INDEX IF NOT EXISTS "coowner_agents_company_id_status_idx" ON "coowner_agents"("company_id", "status");

CREATE TABLE IF NOT EXISTS "coowner_permissions" (
  "id" SERIAL PRIMARY KEY,
  "agent_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "capability" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'ask',
  "limits" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_permissions_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_permissions_agent_id_capability_key"
  ON "coowner_permissions"("agent_id", "capability");
CREATE INDEX IF NOT EXISTS "coowner_permissions_company_id_idx" ON "coowner_permissions"("company_id");

CREATE TABLE IF NOT EXISTS "coowner_conversations" (
  "id" SERIAL PRIMARY KEY,
  "agent_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "user_id" INTEGER NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'chat',
  "title" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_conversations_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "coowner_conversations_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "coowner_conversations_agent_id_idx" ON "coowner_conversations"("agent_id");
CREATE INDEX IF NOT EXISTS "coowner_conversations_company_id_idx" ON "coowner_conversations"("company_id");
CREATE INDEX IF NOT EXISTS "coowner_conversations_user_id_idx" ON "coowner_conversations"("user_id");

CREATE TABLE IF NOT EXISTS "coowner_messages" (
  "id" SERIAL PRIMARY KEY,
  "conversation_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "role" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "metadata" JSONB,
  "input_mode" TEXT NOT NULL DEFAULT 'text',
  "tokens_in" INTEGER NOT NULL DEFAULT 0,
  "tokens_out" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_messages_conversation_id_fkey"
    FOREIGN KEY ("conversation_id") REFERENCES "coowner_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "coowner_messages_conversation_id_idx" ON "coowner_messages"("conversation_id");
CREATE INDEX IF NOT EXISTS "coowner_messages_company_id_idx" ON "coowner_messages"("company_id");

CREATE TABLE IF NOT EXISTS "coowner_actions" (
  "id" SERIAL PRIMARY KEY,
  "agent_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "conversation_id" INTEGER,
  "tool_name" TEXT NOT NULL,
  "args" JSONB NOT NULL,
  "result_summary" TEXT,
  "reason" TEXT,
  "data_used" JSONB,
  "status" TEXT NOT NULL DEFAULT 'proposed',
  "risk_tier" TEXT NOT NULL,
  "approved_by" INTEGER,
  "reversible" BOOLEAN NOT NULL DEFAULT false,
  "undo_payload" JSONB,
  "tokens" INTEGER NOT NULL DEFAULT 0,
  "cost_cents" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_actions_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "coowner_actions_conversation_id_fkey"
    FOREIGN KEY ("conversation_id") REFERENCES "coowner_conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "coowner_actions_agent_id_created_at_idx" ON "coowner_actions"("agent_id", "created_at");
CREATE INDEX IF NOT EXISTS "coowner_actions_company_id_created_at_idx" ON "coowner_actions"("company_id", "created_at");
CREATE INDEX IF NOT EXISTS "coowner_actions_status_idx" ON "coowner_actions"("status");

CREATE TABLE IF NOT EXISTS "coowner_approvals" (
  "id" SERIAL PRIMARY KEY,
  "action_id" INTEGER NOT NULL,
  "agent_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requested_args" JSONB NOT NULL,
  "edited_args" JSONB,
  "decided_by" INTEGER,
  "decided_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_approvals_action_id_fkey"
    FOREIGN KEY ("action_id") REFERENCES "coowner_actions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "coowner_approvals_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "coowner_approvals_decided_by_fkey"
    FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_approvals_action_id_key" ON "coowner_approvals"("action_id");
CREATE INDEX IF NOT EXISTS "coowner_approvals_company_id_status_idx" ON "coowner_approvals"("company_id", "status");
CREATE INDEX IF NOT EXISTS "coowner_approvals_agent_id_status_idx" ON "coowner_approvals"("agent_id", "status");

CREATE TABLE IF NOT EXISTS "coowner_usage_daily" (
  "id" SERIAL PRIMARY KEY,
  "agent_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "date" DATE NOT NULL,
  "tokens_in" INTEGER NOT NULL DEFAULT 0,
  "tokens_out" INTEGER NOT NULL DEFAULT 0,
  "estimated_cost_cents" INTEGER NOT NULL DEFAULT 0,
  "credits_used" INTEGER NOT NULL DEFAULT 0,
  "call_count" INTEGER NOT NULL DEFAULT 0,
  "voice_seconds" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_usage_daily_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_usage_daily_agent_id_date_key" ON "coowner_usage_daily"("agent_id", "date");
CREATE INDEX IF NOT EXISTS "coowner_usage_daily_company_id_date_idx" ON "coowner_usage_daily"("company_id", "date");

CREATE TABLE IF NOT EXISTS "coowner_briefings" (
  "id" SERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "date" DATE NOT NULL,
  "summary" JSONB NOT NULL,
  "narrative" TEXT,
  "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_briefings_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coowner_briefings_company_id_date_key" ON "coowner_briefings"("company_id", "date");
CREATE INDEX IF NOT EXISTS "coowner_briefings_company_id_idx" ON "coowner_briefings"("company_id");

CREATE TABLE IF NOT EXISTS "coowner_followups" (
  "id" SERIAL PRIMARY KEY,
  "agent_id" INTEGER NOT NULL,
  "company_id" INTEGER NOT NULL,
  "due_at" TIMESTAMP(3) NOT NULL,
  "condition" JSONB NOT NULL,
  "next_step" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coowner_followups_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "coowner_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "coowner_followups_company_id_due_at_idx" ON "coowner_followups"("company_id", "due_at");
CREATE INDEX IF NOT EXISTS "coowner_followups_agent_id_status_idx" ON "coowner_followups"("agent_id", "status");
