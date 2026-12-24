import { automationQueue } from '@/lib/automation-queue';
import { withDeadline } from './deadline';

const HEARTBEAT_KEY = 'ai-workforce:redis-worker';
const HEARTBEAT_TTL_SECONDS = 90;

const SCHEDULES = [
  { name: 'ai-workforce-worker', jobId: 'ai-workforce-worker-repeat', every: 60 * 1000 },
  { name: 'ai-workforce-alerts', jobId: 'ai-workforce-alerts-repeat', every: 10 * 60 * 1000 },
  { name: 'ai-workforce-briefing', jobId: 'ai-workforce-briefing-repeat', every: 15 * 60 * 1000 },
  { name: 'ai-workforce-meetings', jobId: 'ai-workforce-meetings-repeat', every: 5 * 60 * 1000 },
] as const;

function isRedisUnavailable(error: unknown) {
  const err = error as { code?: string; message?: string };
  return err?.code === 'ECONNREFUSED' || Boolean(err?.message?.includes('ECONNREFUSED'));
}

export async function markAiWorkforceRedisWorkerAlive() {
  try {
    const client = await automationQueue.client;
    await client.set(HEARTBEAT_KEY, String(Date.now()), 'EX', HEARTBEAT_TTL_SECONDS);
    return true;
  } catch (error) {
    if (isRedisUnavailable(error)) return false;
    throw error;
  }
}

const REDIS_LOOKUP_MS = 1500;

export async function isAiWorkforceRedisWorkerAlive() {
  try {
    return await withDeadline(
      (async () => {
        const client = await automationQueue.client;
        return Boolean(await client.get(HEARTBEAT_KEY));
      })(),
      REDIS_LOOKUP_MS,
      false
    );
  } catch {
    return false;
  }
}

export async function ensureAiWorkforceSchedulers() {
  try {
    for (const schedule of SCHEDULES) {
      await automationQueue.add(
        schedule.name,
        {},
        {
          jobId: schedule.jobId,
          repeat: { every: schedule.every },
        }
      );
    }
    await markAiWorkforceRedisWorkerAlive();
    return true;
  } catch (error) {
    if (isRedisUnavailable(error)) {
      console.warn('[AI Workforce] Redis unavailable — cron fallback will keep running agent jobs');
      return false;
    }
    throw error;
  }
}

export function startAiWorkforceRedisHeartbeat() {
  void markAiWorkforceRedisWorkerAlive().catch(() => undefined);
  const timer = setInterval(() => {
    void markAiWorkforceRedisWorkerAlive().catch(() => undefined);
  }, 30_000);
  timer.unref?.();
  return timer;
}

export async function processAiWorkforceAutomationJob(jobName: string) {
  if (jobName === 'ai-workforce-worker' || jobName === 'ai-workforce-alerts') {
    const { runWorkforceWorker } = await import('./worker');
    return runWorkforceWorker();
  }
  if (jobName === 'ai-workforce-briefing') {
    const { runDailyBriefings } = await import('./briefing');
    return runDailyBriefings();
  }
  if (jobName === 'ai-workforce-meetings') {
    const { runMeetingInvites } = await import('./meetings');
    return runMeetingInvites();
  }
  return { skipped: true, reason: 'Unknown AI Workforce job' };
}
