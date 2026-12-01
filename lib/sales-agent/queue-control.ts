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
  ghostsRemoved: number;
  autopilotPaused: boolean;
}> {
  await upsertSetting('autopilot_paused', 'true', 'behaviour', {
    updatedById: opts?.userId,
  });

  let removedWaiting = 0;
  let removedDelayed = 0;
  let removedActive = 0;

  // Drain a large window — big finds enqueue thousands of sa-discover chunks
  const [waiting, delayed, active] = await Promise.all([
    automationQueue.getJobs(['waiting'], 0, 8000),
    automationQueue.getJobs(['delayed'], 0, 8000),
    automationQueue.getJobs(['active'], 0, 500),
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

  // Sync createdCount from real members — Stop must keep already-discovered leads in the group
  const stoppedWithMembers = await (prisma as any).saDiscoveryGroup.findMany({
    where: { status: 'STOPPED' },
    select: { id: true, createdCount: true, _count: { select: { members: true } } },
    take: 80,
  });
  for (const g of stoppedWithMembers) {
    const members = g._count?.members || 0;
    if (members > 0 && (g.createdCount || 0) < members) {
      try {
        await (prisma as any).saDiscoveryGroup.update({
          where: { id: g.id },
          data: { createdCount: members },
        });
      } catch {
        /* ignore */
      }
    }
  }

  // Drop empty ghost groups only (no members) — never delete groups that hold saved leads
  const emptyGhosts = await (prisma as any).saDiscoveryGroup.findMany({
    where: {
      status: { in: ['STOPPED', 'COMPLETED', 'QUEUED', 'RUNNING'] },
      createdCount: 0,
    },
    select: { id: true, _count: { select: { members: true } } },
    take: 50,
  });
  let ghostsRemoved = 0;
  for (const g of emptyGhosts) {
    if ((g._count?.members || 0) > 0) continue;
    try {
      await (prisma as any).saDiscoveryGroup.delete({ where: { id: g.id } });
      ghostsRemoved++;
    } catch {
      /* ignore */
    }
  }

  await saLog({
    category: 'job',
    action: 'queue_stopped',
    message: `Sales-agent queue stopped (waiting=${removedWaiting} delayed=${removedDelayed} active=${removedActive} groups=${groups.count} emptyGhosts=${ghostsRemoved})`,
    userId: opts?.userId,
    details: {
      removedWaiting,
      removedDelayed,
      removedActive,
      groupsStopped: groups.count,
      ghostsRemoved,
      stopEmails: !!opts?.stopEmails,
    },
  });

  return {
    removedWaiting,
    removedDelayed,
    removedActive,
    groupsStopped: groups.count,
    ghostsRemoved,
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
