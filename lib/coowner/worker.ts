import { acquireLease, releaseLease, renewLease } from './lease';
import { isAiCoownerGloballyEnabled } from './flags';
import { getCoownerPlatformSettings } from './platform-settings';
import {
  claimFairJobs,
  enqueueEnabledCompanyCycles,
  failJob,
  finishJob,
  recoverStaleJobs,
  recoverStuckWork,
  renewJobLease,
} from './queue';
import { expirePendingApprovals, recoverInterruptedActions } from './action-recovery';
import { LEASE_RENEW_MS, WORKER_LEASE_MS } from './queue-policy';
import { runCompanyCycle } from './orchestrator';
import { logExecution } from './execution-log';
import { requireCompanyId } from './scope';

export async function runWorkforceWorker(now = new Date()) {
  if (!isAiCoownerGloballyEnabled()) {
    return { skipped: true, reason: 'AI Workforce is disabled' };
  }
  const settings = await getCoownerPlatformSettings();

  const workerId = `workforce:${process.pid}:${now.getTime()}`;
  const locked = await acquireLease('workforce-worker', workerId, WORKER_LEASE_MS, now);
  if (!locked) {
    return { skipped: true, reason: 'Another worker holds the lease' };
  }

  try {
    const recovered =
      (await recoverStaleJobs(now)) +
      (await recoverStuckWork(now)) +
      (await recoverInterruptedActions(now)) +
      (await expirePendingApprovals(now));
    if (!settings.platformEnabled || !settings.alertsEnabled) {
      return { skipped: true, reason: 'Background alerts are paused', recovered };
    }
    const queued = await enqueueEnabledCompanyCycles(now);
    const jobs = await claimFairJobs(workerId, now);
    let completed = 0;
    let failed = 0;
    let partial = 0;
    for (const job of jobs) {
      let leaseLost = false;
      const beat = setInterval(() => {
        void renewLease('workforce-worker', workerId, WORKER_LEASE_MS).catch(() => {
          leaseLost = true;
        });
        void renewJobLease(job.id, workerId).catch(() => {
          leaseLost = true;
        });
      }, LEASE_RENEW_MS);
      try {
        await renewLease('workforce-worker', workerId, WORKER_LEASE_MS);
        await renewJobLease(job.id, workerId);
        if (job.kind !== 'company_cycle') {
          await finishJob(job.id, workerId);
          continue;
        }
        const cycle = await runCompanyCycle(job.companyId, job.id, now);
        if (leaseLost) throw new Error('Worker lease was lost during the company cycle');
        await finishJob(job.id, workerId);
        if (cycle.budgetExceeded || cycle.work.failed > 0 || cycle.work.unverified > 0) partial += 1;
        else completed += 1;
      } catch (error) {
        failed += 1;
        await failJob(job, workerId, error);
        await logExecution({
          companyId: job.companyId,
          jobId: job.id,
          event: 'job_failed',
          detail: { message: error instanceof Error ? error.message : 'Job failed' },
        }).catch(() => undefined);
      } finally {
        clearInterval(beat);
      }
    }
    return {
      skipped: false,
      recovered,
      companies: queued.companies,
      queued: queued.queued,
      claimed: jobs.length,
      completed,
      partial,
      failed,
    };
  } finally {
    await releaseLease('workforce-worker', workerId);
  }
}

export async function workforceHealth() {
  const prisma = (await import('@/lib/prisma')).default;
  const [queued, running, failed, dead, openWork, failedNotices] = await Promise.all([
    prisma.coownerJob.count({ where: { status: 'queued' } }),
    prisma.coownerJob.count({ where: { status: 'running' } }),
    prisma.coownerJob.count({ where: { status: 'failed' } }),
    prisma.coownerJob.count({ where: { status: 'dead' } }),
    prisma.coownerWorkItem.count({ where: { status: { in: ['pending', 'planning', 'in_progress', 'waiting_approval', 'waiting_collab'] } } }),
    prisma.coownerNotice.count({ where: { status: { in: ['failed', 'partial'] } } }),
  ]);
  return {
    ok: dead === 0 && failed === 0,
    queued,
    running,
    failed,
    dead,
    openWork,
    failedNotices,
    checkedAt: new Date().toISOString(),
  };
}

export async function companyWorkforceHealth(companyId: number) {
  const scoped = requireCompanyId(companyId);
  const prisma = (await import('@/lib/prisma')).default;
  const [queued, running, failed, dead, openWork, failedWork, failedNotices, lastCycle, pause] = await Promise.all([
    prisma.coownerJob.count({ where: { companyId: scoped, status: 'queued' } }),
    prisma.coownerJob.count({ where: { companyId: scoped, status: 'running' } }),
    prisma.coownerJob.count({ where: { companyId: scoped, status: 'failed' } }),
    prisma.coownerJob.count({ where: { companyId: scoped, status: 'dead' } }),
    prisma.coownerWorkItem.count({
      where: { companyId: scoped, status: { in: ['pending', 'planning', 'in_progress', 'waiting_approval', 'waiting_collab'] } },
    }),
    prisma.coownerWorkItem.count({ where: { companyId: scoped, status: 'failed' } }),
    prisma.coownerNotice.count({ where: { companyId: scoped, status: { in: ['failed', 'partial'] } } }),
    prisma.coownerExecutionLog.findFirst({
      where: { companyId: scoped, event: { in: ['cycle_finished', 'cycle_failed', 'job_failed', 'analysis_failed'] } },
      orderBy: { id: 'desc' },
      select: { event: true, createdAt: true },
    }),
    prisma.coownerCompanySettings.findUnique({
      where: { companyId: scoped },
      select: { emergencyPaused: true, autonomousEnabled: true, backgroundAiEnabled: true, pauseReason: true },
    }),
  ]);
  const latestFailed = lastCycle?.event === 'cycle_failed' || lastCycle?.event === 'job_failed' || lastCycle?.event === 'analysis_failed';
  const paused = Boolean(pause?.emergencyPaused);
  return {
    ok: dead === 0 && failed === 0 && failedWork === 0 && !latestFailed && !pause?.emergencyPaused,
    queued,
    running,
    failed,
    dead,
    openWork,
    failedWork,
    failedNotices,
    paused,
    pauseReason: pause?.pauseReason || (paused ? 'Autonomous work is off until an owner turns it on.' : null),
    latestEvent: lastCycle?.event || null,
    checkedAt: new Date().toISOString(),
  };
}
