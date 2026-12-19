-- Agent language and portrait defaults. voice_language already exists.

ALTER TABLE "coowner_agents"
  ALTER COLUMN "avatar_type" SET DEFAULT 'stork';

UPDATE "coowner_agents"
SET "voice_language" = 'en'
WHERE "voice_language" IS NULL OR BTRIM("voice_language") = '';

UPDATE "coowner_agents"
SET "avatar_type" = 'photo'
WHERE ("avatar_type" IS NULL OR "avatar_type" = 'orb')
  AND "avatar_url" IS NOT NULL
  AND BTRIM("avatar_url") <> '';

UPDATE "coowner_agents"
SET "avatar_type" = 'stork'
WHERE "avatar_type" IS NULL OR "avatar_type" = 'orb';
