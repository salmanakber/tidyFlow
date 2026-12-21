# AI Workforce 2.0

Background agents run as a queued management team. Existing chat, calls, meetings, permissions, approvals, email and SMS stay in place.

## What runs in the background

- The 10-minute alert scan still checks the existing operating rules.
- A worker claims company cycles with a database lease, renews that lease while a job runs, and recovers expired or abandoned jobs.
- Each finding becomes a work item with an owner, status, reason, dependencies and outcome.
- Agents execute only through existing tools and the Auto / Ask / Off permission check.
- After an action, the work stays open until a follow-up check confirms the result.
- A limited daily AI review can add new findings. Failed reviews count toward the daily limit. Unchanged operations are not reviewed again.
- Agents can ask another department for information. The receiving agent uses its own permissions and company data.

## Owner controls

Open AI Workforce:

- Permissions: pause the whole workforce, pause meeting voice, turn autonomous work and background AI review on or off, and set email and SMS.
- Existing companies start with autonomous work and background AI review off until an owner turns them on.
- Activity: current tasks, completed work, failed work, collaboration history, credits and company memory.
- Meeting lobby: previous meeting summaries and assigned follow-up items.

## Environment

Existing values still apply:

- `DATABASE_URL`
- `CRON_SECRET`
- `CRON_BASE_URL` or `NEXT_PUBLIC_API_URL`
- AI provider keys already used by chat
- `AI_COOWNER_ENABLED`

Gemini Live uses the Gemini key from Admin → TidyFlow AI. If that key is empty, `GOOGLE_AI_API_KEY` or `GEMINI_API_KEY` is used. The Live model and on/off switch are set in Admin → AI Workforce. `GEMINI_LIVE_MODEL` and `GEMINI_LIVE_ENABLED` are fallbacks only.

The Live session is minted on the server with a short-lived token. The permanent Gemini key is never sent to the browser.

No new required secret was added. The worker uses the same cron secret.

## Migration

From `web/`:

```bash
npx prisma generate
npx prisma db push
```

If you prefer SQL, apply these files in order after reviewing them against the live database:

1. `prisma/migrations/20261221233000_ai_workforce_autonomy/migration.sql`
2. `prisma/migrations/20261221234500_ai_workforce_hardening/migration.sql`

The hardening migration adds pause columns and turns autonomous work and background AI review off for existing companies. Existing operational data is kept.

## Deploy

1. Copy the new code.
2. Run the migration.
3. Build the app.
4. Restart `mayaops-web`.
5. Confirm cron can reach `/api/cron/ai-workforce-worker` every minute and `/api/cron/ai-workforce-alerts` every 10 minutes.
6. Open Admin → AI Workforce and run the worker health check.
7. An owner must explicitly turn autonomous work back on if the company wants background actions.

## Monitoring

- Company Activity shows background health for that company only.
- Admin job `health` reports queued, running, failed and dead jobs.
- A dead job means retries were exhausted. Fix the error, then run the worker again after the next cycle is queued.

## Rollback

1. Set emergency pause on, or set company autonomous work off in Permissions, or set `AI_COOWNER_ENABLED=false`.
2. Restart the previous build.
3. The new tables and pause columns can remain. Older code ignores them.
4. Do not drop the tables until you no longer need the recorded work, memory or meeting outcomes.
5. If you must restore the previous autonomy defaults, do that only after an owner decision. The hardening migration intentionally turned those switches off.
