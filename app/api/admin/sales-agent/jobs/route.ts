import { NextRequest, NextResponse } from 'next/server';
import { requireSalesAgentAdmin, jsonOk, jsonError } from '@/lib/sales-agent/auth';
import { automationQueue } from '@/lib/automation-queue';
import prisma from '@/lib/prisma';
import { reconcileStuckDiscoveryGroups } from '@/lib/sales-agent/groups';
import { stopSalesAgentQueue, resumeAutopilot } from '@/lib/sales-agent/queue-control';
import { runAutopilotContinuousTick } from '@/lib/sales-agent/autopilot';

const SA_PREFIXES = [
  'sa-discover',
  'sa-analyze',
  'sa-send',
  'sa-retry',
  'sa-sync',
  'sa-sweep',
  'sa-autopilot',
  'sa-run',
  'sa-scheduler',
  'sa-cron',
];

function isSalesAgentJob(name?: string | null) {
  if (!name) return false;
  return SA_PREFIXES.some((p) => name.startsWith(p));
}

function serializeJob(job: any) {
  const processedOn = job.processedOn || null;
  const ageMs = processedOn ? Date.now() - processedOn : job.timestamp ? Date.now() - job.timestamp : 0;
  return {
    id: job.id,
    name: job.name,
    data: job.data,
    progress: job.progress,
    attemptsMade: job.attemptsMade,
    timestamp: job.timestamp,
    processedOn,
    finishedOn: job.finishedOn,
    failedReason: job.failedReason,
    delay: job.opts?.delay,
    ageMs,
    ageSec: Math.round(ageMs / 1000),
    possiblyStuck: ageMs > 5 * 60 * 1000,
  };
}

/** Live view of Redis/BullMQ sales-agent jobs on tidyflow-automation. */
export async function GET(request: NextRequest) {
  const gate = await requireSalesAgentAdmin(request);
  if (gate instanceof NextResponse) return gate;

  try {
    // Heal abandoned discovery groups so progress isn't stuck forever
    await reconcileStuckDiscoveryGroups().catch(() => undefined);

    const [waiting, active, delayed, completed, failed, groups] = await Promise.all([
      automationQueue.getJobs(['waiting'], 0, 200),
      automationQueue.getJobs(['active'], 0, 50),
      automationQueue.getJobs(['delayed'], 0, 80),
      automationQueue.getJobs(['completed'], 0, 40),
      automationQueue.getJobs(['failed'], 0, 40),
      (prisma as any).saDiscoveryGroup.findMany({
        where: { status: { in: ['RUNNING', 'QUEUED'] } },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      }),
    ]);

    const filter = (jobs: any[]) =>
      jobs.filter((j) => isSalesAgentJob(j.name)).map(serializeJob);

    const saWaiting = filter(waiting);
    const saActive = filter(active);
    const saDelayed = filter(delayed);
    const saCompleted = filter(completed);
    const saFailed = filter(failed);

    const recentLogs = await (prisma as any).saSystemLog.findMany({
      where: {
        OR: [
          { category: 'job' },
          { category: 'google_places' },
          { category: 'search' },
          { category: 'crawl' },
          { category: 'campaign' },
          { category: 'ai' },
          { action: { contains: 'discover' } },
          { action: { contains: 'analyze' } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    const byPrefix = (jobs: any[], prefix: string) =>
      jobs.filter((j) => String(j.name || '').startsWith(prefix)).length;

    const discoverImmediate = byPrefix(saWaiting, 'sa-discover') + byPrefix(saActive, 'sa-discover');
    const groupProgress = (groups || []).map((g: any) => {
      const total = Math.max(0, Number(g.totalChunks) || 0);
      const done = Math.min(total || Number(g.completedChunks) || 0, Number(g.completedChunks) || 0);
      const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      return {
        id: g.id,
        label: g.label,
        status: g.status,
        completedChunks: g.completedChunks,
        totalChunks: g.totalChunks,
        createdCount: g.createdCount,
        skippedCount: g.skippedCount,
        progressPct: pct,
        updatedAt: g.updatedAt,
      };
    });

    // Prefer real discovery-group progress over Bull completed-list math
    const primaryGroup = groupProgress[0];
    const progressPct = primaryGroup
      ? primaryGroup.progressPct
      : saWaiting.length + saActive.length === 0
        ? 100
        : Math.min(
            95,
            Math.round(
              ((saCompleted.length + saFailed.length) /
                Math.max(
                  1,
                  saWaiting.length + saActive.length + saCompleted.length + saFailed.length
                )) *
                100
            )
          );

    const stuckActive = saActive.filter((j) => j.possiblyStuck);

    const counts = {
      waiting: saWaiting.length,
      active: saActive.length,
      delayed: saDelayed.length,
      completed: saCompleted.length,
      failed: saFailed.length,
      immediate: saWaiting.length + saActive.length,
      discoverWaiting: byPrefix(saWaiting, 'sa-discover'),
      discoverActive: byPrefix(saActive, 'sa-discover'),
      analyzeWaiting: byPrefix(saWaiting, 'sa-analyze'),
      analyzeActive: byPrefix(saActive, 'sa-analyze'),
      progressPct,
      stuckActive: stuckActive.length,
      discoverImmediate,
    };

    return jsonOk({
      redis: true,
      queue: 'tidyflow-automation',
      counts,
      progressPct,
      groupProgress,
      stuckActive,
      waiting: saWaiting,
      active: saActive,
      delayed: saDelayed,
      completed: saCompleted,
      failed: saFailed,
      recentLogs,
      howItWorks: {
        discovery:
          'Progress = searches finished ÷ planned (not companies in Leads). Empty list means 0 saved — use Stop, then a smaller Find.',
        emails:
          'Timestamps update while a chunk crawls sites — that can take a few minutes per search.',
      },
    });
  } catch (err: any) {
    return jsonOk({
      redis: false,
      error: err.message || 'Background jobs unavailable',
      counts: {
        waiting: 0,
        active: 0,
        delayed: 0,
        completed: 0,
        failed: 0,
        immediate: 0,
        discoverWaiting: 0,
        discoverActive: 0,
        analyzeWaiting: 0,
        analyzeActive: 0,
        progressPct: 0,
        stuckActive: 0,
        discoverImmediate: 0,
      },
      progressPct: 0,
      groupProgress: [],
      stuckActive: [],
      waiting: [],
      active: [],
      delayed: [],
      completed: [],
      failed: [],
      recentLogs: [],
      howItWorks: {
        discovery: 'Search is chunked by keyword × country × city.',
        emails: 'Same campaign cannot email the same company twice.',
      },
    });
  }
}

/** Recover stuck discovery / clear failed SA jobs */
export async function POST(request: NextRequest) {
  const gate = await requireSalesAgentAdmin(request);
  if (gate instanceof NextResponse) return gate;

  const body = await request.json().catch(() => ({}));
  if (body.action === 'reconcile_groups') {
    const result = await reconcileStuckDiscoveryGroups();
    return jsonOk(result);
  }

  if (body.action === 'fail_stuck_active') {
    const active = await automationQueue.getJobs(['active'], 0, 50);
    let moved = 0;
    for (const job of active) {
      if (!isSalesAgentJob(job.name)) continue;
      const age = job.processedOn ? Date.now() - job.processedOn : 0;
      if (age < 6 * 60 * 1000) continue;
      try {
        const groupId = job.data?.discoveryGroupId;
        // Active jobs are locked by the worker — remove is the safest admin recovery
        await job.remove();
        if (groupId) {
          const { recordDiscoveryChunkResult } = await import('@/lib/sales-agent/groups');
          await recordDiscoveryChunkResult(groupId, {
            created: 0,
            skipped: 0,
            leads: [],
          });
        }
        moved++;
      } catch {
        /* lock held — worker must finish or be restarted */
      }
    }
    await reconcileStuckDiscoveryGroups().catch(() => undefined);
    return jsonOk({ moved });
  }

  /** Emergency stop — drain find/analyze queue + pause continuous autopilot */
  if (body.action === 'stop_queue') {
    const result = await stopSalesAgentQueue({
      stopEmails: !!body.stopEmails,
      userId: gate.userId,
    });
    return jsonOk(result);
  }

  if (body.action === 'resume_autopilot') {
    const result = await resumeAutopilot(gate.userId);
    return jsonOk(result);
  }

  if (body.action === 'run_autopilot_tick') {
    const result = await runAutopilotContinuousTick();
    return jsonOk(result);
  }

  return jsonError('Unknown action');
}
