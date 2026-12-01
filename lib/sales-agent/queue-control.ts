/**
 * Admin controls: stop / drain sales-agent queue safely.
 */
import { automationQueue } from '@/lib/automation-queue';
import prisma from '@/lib/prisma';
import { upsertSetting } from './config';
import { saLog } from './logger';

const STOPPABLE_PREFIXES = [
  'sa-discover',
  'sa-analyze',
  'sa-run-scheduler',
];

function isStoppable(name?: string | null) {
  if (!name) return false;
  return STOPPABLE_PREFIXES.some((p) => name.startsWith(p));
}

export async function stopSalesAgentQueue(opts?: {
  /** Also cancel delayed / waiting outbound email jobs */
  stopEmails?: boolean;
  userId?: number;
}): Promise<{
  removedWaiting: number;
  removedDelayed: number;
  removedActive: number;
  groupsStopped: number;
  autopilotPaused: boolean;
}> {
  await upsertSetting('autopilot_paused', 'true', 'behaviour', {
    updatedById: opts?.userId,
  });

  let removedWaiting = 0;
  let removedDelayed = 0;
  let removedActive = 0;

  const [waiting, delayed, active] = await Promise.all([
    automationQueue.getJobs(['waiting'], 0, 2000),
    automationQueue.getJobs(['delayed'], 0, 2000),
    automationQueue.getJobs(['active'], 0, 200),
  ]);

  for (const job of waiting) {
    if (!isStoppable(job.name) && !(opts?.stopEmails && String(job.name || '').startsWith('sa-send'))) {
      continue;
    }
    try {
      await job.remove();
      removedWaiting++;
    } catch {
      /* ignore */
    }
  }

  for (const job of delayed) {
    const name = String(job.name || '');
    const stop =
      isStoppable(name) ||
      (opts?.stopEmails && (name.startsWith('sa-send') || name.startsWith('sa-retry')));
    if (!stop) continue;
    try {
      await job.remove();
      removedDelayed++;
    } catch {
      /* ignore */
    }
  }

  // Active jobs are locked — best-effort remove; restart worker if they linger
  for (const job of active) {
    if (!isStoppable(job.name) && !(opts?.stopEmails && String(job.name || '').startsWith('sa-send'))) {
      continue;
    }
    try {
      await job.remove();
      removedActive++;
    } catch {
      /* locked */
    }
  }

  const groups = await (prisma as any).saDiscoveryGroup.updateMany({
    where: { status: { in: ['RUNNING', 'QUEUED'] } },
    data: { status: 'STOPPED' },
  });

  await saLog({
    category: 'job',
    action: 'queue_stopped',
    message: `Sales-agent queue stopped (waiting=${removedWaiting} delayed=${removedDelayed} active=${removedActive} groups=${groups.count})`,
    userId: opts?.userId,
    details: {
      removedWaiting,
      removedDelayed,
      removedActive,
      groupsStopped: groups.count,
      stopEmails: !!opts?.stopEmails,
    },
  });

  return {
    removedWaiting,
    removedDelayed,
    removedActive,
    groupsStopped: groups.count,
    autopilotPaused: true,
  };
}

export async function resumeAutopilot(userId?: number) {
  await upsertSetting('autopilot_paused', 'false', 'behaviour', { updatedById: userId });
  await saLog({
    category: 'job',
    action: 'autopilot_resumed',
    message: 'Autopilot resumed',
    userId,
  });
  return { resumed: true };
}
