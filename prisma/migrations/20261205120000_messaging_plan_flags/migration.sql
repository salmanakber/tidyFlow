-- Plan gates for WhatsApp + Twilio SMS per subscription tier
ALTER TABLE "subscription_plan_limits"
  ADD COLUMN IF NOT EXISTS "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "twilio_sms_enabled" BOOLEAN NOT NULL DEFAULT false;

-- Sensible defaults: Standard+ Twilio, Premium WhatsApp
UPDATE "subscription_plan_limits"
SET "twilio_sms_enabled" = true
WHERE "tier" IN ('STANDARD', 'PREMIUM');

UPDATE "subscription_plan_limits"
SET "whatsapp_enabled" = true
WHERE "tier" = 'PREMIUM';
