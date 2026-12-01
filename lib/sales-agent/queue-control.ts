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

type ClearFindOpts = {
  userId?: number;
  /** Manual Clear stuck pauses Autopilot. Background heal must leave it running. */
  pauseAutopilot?: boolean;
  /** Only remove find jobs older than this (ms). 0 = remove all matching. */
  olderThanMs?: number;
  /** Also clear analyze jobs (manual Clear stuck). Heal defaults to find-only. */
  includeAnalyze?: boolean;
};

/**
 * Force-clear find/analyze jobs (waiting + delayed + best-effort active).
 * Unstick alone cannot remove BullMQ locked actives — this drains the rest and closes empty groups.
 */
export async function forceClearFindQueue(opts?: ClearFindOpts) {
  const pauseAutopilot = opts?.pauseAutopilot !== false;
  const olderThanMs = Math.max(0, Number(opts?.olderThanMs) || 0);
  const includeAnalyze = opts?.includeAnalyze !== false;
  let removedWaiting = 0;
  let removedDelayed = 0;
  let removedActive = 0;
  let lockedActive = 0;

  const prefixes = includeAnalyze ? ['sa-discover', 'sa-analyze'] : ['sa-discover'];
  const match = (name?: string | null) =>
    prefixes.some((p) => String(name || '').startsWith(p));
  const isOldEnough = (job: any) => {
    if (!olderThanMs) return true;
    const started = job.processedOn || job.timestamp || 0;
    return started > 0 && Date.now() - started >= olderThanMs;
  };

  const [waiting, delayed, active] = await Promise.all([
    automationQueue.getJobs(['waiting'], 0, 8000),
    automationQueue.getJobs(['delayed'], 0, 8000),
    automationQueue.getJobs(['active'], 0, 500),
  ]);

  for (const job of [...waiting]) {
    if (!match(job.name) || !isOldEnough(job)) continue;
    try {
      await job.remove();
      removedWaiting++;
    } catch {
      /* ignore */
    }
  }
  for (const job of delayed) {
    if (!match(job.name)) continue;
    // Delayed find jobs block continuous mode forever — always clear them on heal/unstick
    try {
      await job.remove();
      removedDelayed++;
    } catch {
      /* ignore */
    }
  }
  for (const job of active) {
    if (!match(job.name) || !isOldEnough(job)) continue;
    try {
      // Prefer failing the job so the worker releases the lock on next stall
      if (typeof (job as any).moveToFailed === 'function') {
        await (job as any).moveToFailed(
          new Error(pauseAutopilot ? 'Force-cleared by admin Unstick' : 'Auto-healed hung find'),
          '0',
          true
        );
        removedActive++;
        continue;
      }
      await job.remove();
      removedActive++;
    } catch {
      lockedActive++;
      try {
        await job.remove();
        removedActive++;
        lockedActive--;
      } catch {
        /* still locked — needs worker restart */
      }
    }
  }

  // Close running discovery groups (esp. 0-company ghost progress at 93%)
  const running = await (prisma as any).saDiscoveryGroup.findMany({
    where: { status: { in: ['RUNNING', 'QUEUED'] } },
    select: { id: true, createdCount: true, _count: { select: { members: true } } },
    take: 50,
  });
  let groupsClosed = 0;
  let ghostsRemoved = 0;
  for (const g of running) {
    const members = g._count?.members || 0;
    try {
      if (members === 0 && (g.createdCount || 0) === 0) {
        await (prisma as any).saDiscoveryGroup.delete({ where: { id: g.id } });
        ghostsRemoved++;
      } else {
        await (prisma as any).saDiscoveryGroup.update({
          where: { id: g.id },
          data: {
            status: 'STOPPED',
            createdCount: Math.max(g.createdCount || 0, members),
          },
        });
        groupsClosed++;
      }
    } catch {
      /* ignore */
    }
  }

  if (pauseAutopilot) {
    await upsertSetting('autopilot_paused', 'true', 'behaviour', { updatedById: opts?.userId });
  }

  await saLog({
    category: 'job',
    action: pauseAutopilot ? 'force_clear_find' : 'autopilot_auto_heal_find',
    message: `Cleared find queue waiting=${removedWaiting} delayed=${removedDelayed} active=${removedActive} locked=${lockedActive} pause=${pauseAutopilot}`,
    userId: opts?.userId,
    details: {
      removedWaiting,
      removedDelayed,
      removedActive,
      lockedActive,
      groupsClosed,
      ghostsRemoved,
      pauseAutopilot,
      olderThanMs,
    },
  });

  return {
    removedWaiting,
    removedDelayed,
    removedActive,
    lockedActive,
    groupsClosed,
    ghostsRemoved,
    autopilotPaused: pauseAutopilot,
    needsWorkerRestart: lockedActive > 0,
  };
}

/**
 * Background heal for continuous Autopilot — only when the find pipeline is stuck
 * (delayed backlog, hung actives, ghost 0-company progress). Does NOT pause Autopilot.
 */
export async function autoHealFindPipeline(): Promise<{
  healed: boolean;
  reason?: string;
  removedWaiting: number;
  removedDelayed: number;
  removedActive: number;
  lockedActive: number;
  groupsClosed: number;
  ghostsRemoved: number;
}> {
  const match = (name?: string | null) => String(name || '').startsWith('sa-discover');
  const [waiting, delayed, active] = await Promise.all([
    automationQueue.getJobs(['waiting'], 0, 8000),
    automationQueue.getJobs(['delayed'], 0, 8000),
    automationQueue.getJobs(['active'], 0, 500),
  ]);

  const findWaiting = waiting.filter((j) => match(j.name));
  const findDelayed = delayed.filter((j) => match(j.name));
  const findActive = active.filter((j) => match(j.name));
  // Discover chunks can run ~4m — don't treat normal crawls as hung
  const hungActive = findActive.filter((j) => {
    const started = j.processedOn || j.timestamp || 0;
    return started > 0 && Date.now() - started > 5 * 60 * 1000;
  });
  const backlog = findWaiting.length + findDelayed.length + findActive.length;

  const running = await (prisma as any).saDiscoveryGroup.findMany({
    where: { status: { in: ['RUNNING', 'QUEUED'] } },
    select: {
      id: true,
      createdCount: true,
      completedChunks: true,
      totalChunks: true,
      updatedAt: true,
      _count: { select: { members: true } },
    },
    take: 50,
  });

  const ghostOrStale = running.filter((g: any) => {
    const members = g._count?.members || 0;
    const created = g.createdCount || 0;
    const done = g.completedChunks || 0;
    const staleMs = Date.now() - new Date(g.updatedAt).getTime();
    // Fake progress with no leads
    if (members === 0 && created === 0 && done >= 2) return true;
    // Abandoned group (no updates) while queue looks idle or delayed-only
    if (staleMs > 3 * 60 * 1000 && findActive.length === 0) return true;
    // Near-complete with nothing saved
    if (g.totalChunks > 0 && done / g.totalChunks >= 0.8 && created === 0 && members === 0) {
      return true;
    }
    return false;
  });

  let reason: string | undefined;
  if (findDelayed.length > 0) reason = `delayed_find_${findDelayed.length}`;
  else if (hungActive.length > 0) reason = `hung_active_${hungActive.length}`;
  else if (ghostOrStale.length > 0) reason = `ghost_groups_${ghostOrStale.length}`;
  else if (backlog > 8) reason = `find_backlog_${backlog}`;
  // Orphan find jobs with no live discovery group — unblock continuous tick
  else if (backlog > 0 && running.length === 0) reason = `orphan_find_${backlog}`;

  if (!reason) {
    return {
      healed: false,
      removedWaiting: 0,
      removedDelayed: 0,
      removedActive: 0,
      lockedActive: 0,
      groupsClosed: 0,
      ghostsRemoved: 0,
    };
  }

  const cleared = await forceClearFindQueue({
    pauseAutopilot: false,
    includeAnalyze: false,
    olderThanMs: 0,
  });

  return { healed: true, reason, ...cleared };
}
