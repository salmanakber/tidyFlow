import { automationQueue } from '@/lib/automation-queue';
import { discoverViaGooglePlaces, discoverViaSearchEngine, discoverMultiLocation } from './discovery';
import { analyzeLeadCompany } from './analyzer';
import { deliverSalesEmail, retryFailedEmail } from './email';
import prisma from '@/lib/prisma';
import { saLog } from './logger';
import { buildLocationCombos } from './location-pairs';

function isRedisUnavailable(error: unknown) {
  const err = error as { code?: string; message?: string };
  return err?.code === 'ECONNREFUSED' || err?.message?.includes('ECONNREFUSED');
}

/** Enqueue onto tidyflow-automation (same worker as billing/cron). */
async function addJob(name: string, data: Record<string, unknown>, opts: Record<string, unknown> = {}) {
  try {
    await automationQueue.add(name, data, opts as any);
    return true;
  } catch (error) {
    if (isRedisUnavailable(error)) {
      console.warn(`[SalesAgent] Redis unavailable — running ${name} inline`);
      return false;
    }
    throw error;
  }
}

export async function enqueuePlacesDiscovery(payload: Record<string, unknown>) {
  const queued = await addJob('sa-discover-places', payload, {
    jobId: `sa-discover-places-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  });
  if (!queued) await discoverViaGooglePlaces(payload as any);
  return queued;
}

export async function enqueueSearchDiscovery(payload: Record<string, unknown>) {
  const queued = await addJob('sa-discover-search', payload, {
    jobId: `sa-discover-search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  });
  if (!queued) await discoverViaSearchEngine(payload as any);
  return queued;
}

export async function enqueueMultiDiscovery(payload: Record<string, unknown>) {
  const methods: Array<'google_places' | 'search_engine'> =
    Array.isArray(payload.methods) && payload.methods.length
      ? (payload.methods as Array<'google_places' | 'search_engine'>)
      : [(payload.method as 'google_places' | 'search_engine') || 'google_places'];
  // Explicit only — when both sources run, Places covers GBP and search finds websites
  const profileOnly = payload.profileOnly === true;
  const keywords = (payload.keywords as string[]) || [];
  const countries = ((payload.countries as string[]) || []).filter(Boolean);
  const cities = ((payload.cities as string[]) || []).filter(Boolean);
  let citiesByCountry =
    payload.citiesByCountry && typeof payload.citiesByCountry === 'object'
      ? (payload.citiesByCountry as Record<string, string[]>)
      : null;
  if (typeof payload.citiesByCountry === 'string') {
    try {
      citiesByCountry = JSON.parse(payload.citiesByCountry as string);
    } catch {
      citiesByCountry = null;
    }
  }

  // Hard safety: never enqueue thousands of chunks (UI freezes / queue floods)
  const MAX_CHUNKS = 48;
  let safeKeywords = keywords.slice();
  let locationCombos = buildLocationCombos({ countries, cities, citiesByCountry });
  if (!locationCombos.length) locationCombos = [{ country: countries[0], city: undefined }];

  let totalChunks = Math.max(1, safeKeywords.length * locationCombos.length * methods.length);
  if (totalChunks > MAX_CHUNKS) {
    while (locationCombos.length > 1 && safeKeywords.length * locationCombos.length * methods.length > MAX_CHUNKS) {
      locationCombos = locationCombos.slice(0, Math.ceil(locationCombos.length / 2));
    }
    while (safeKeywords.length > 1 && safeKeywords.length * locationCombos.length * methods.length > MAX_CHUNKS) {
      safeKeywords = safeKeywords.slice(0, Math.ceil(safeKeywords.length / 2));
    }
    totalChunks = Math.min(
      MAX_CHUNKS,
      Math.max(1, safeKeywords.length * locationCombos.length * methods.length)
    );
    console.warn(
      `[SalesAgent] Discovery capped to ~${totalChunks} location-safe chunks`
    );
  }

  const { createDiscoveryGroup } = await import('./groups');
  const groupMethod =
    methods.length > 1 ? 'MIXED' : methods[0] === 'search_engine' ? 'search_engine' : 'google_places';

  let group: any;
  const existingGroupId = payload.discoveryGroupId ? Number(payload.discoveryGroupId) : 0;
  if (existingGroupId > 0) {
    group = await (prisma as any).saDiscoveryGroup.findUnique({ where: { id: existingGroupId } });
    if (!group) throw new Error(`Discovery group ${existingGroupId} not found`);
    group = await (prisma as any).saDiscoveryGroup.update({
      where: { id: existingGroupId },
      data: {
        status: 'QUEUED',
        totalChunks: { increment: totalChunks },
      },
    });
  } else {
    group = await createDiscoveryGroup({
      method: groupMethod,
      countries,
      cities,
      keywords,
      totalChunks,
      userId: payload.userId as number | undefined,
      status: 'QUEUED',
      label: typeof payload.groupLabel === 'string' ? payload.groupLabel.trim() || undefined : undefined,
    });
  }

  // Chunked queue: one Redis job per keyword × valid (country, city) pair × method
  let enqueued = 0;
  let ranInline = 0;
  let chunkIndex = 0;

  for (const keyword of safeKeywords) {
    for (const loc of locationCombos) {
      for (const method of methods) {
        if (chunkIndex >= MAX_CHUNKS) break;
        const chunk = {
          keyword,
          country: loc.country,
          city: loc.city,
          maxResults: payload.maxResults,
          campaignId: payload.campaignId,
          userId: payload.userId,
          discoveryGroupId: group.id,
          filters: payload.filters,
          profileOnly: method === 'search_engine' ? profileOnly : undefined,
          lean: payload.lean === true,
          chunkIndex,
        };
        chunkIndex++;
        const jobName = method === 'search_engine' ? 'sa-discover-search' : 'sa-discover-places';
          const queued = await addJob(jobName, chunk as any, {
            jobId: `${jobName}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            // Long crawls — don't thrash retries (chunk progress is counted once)
            attempts: 1,
            // Must cover full DuckDuckGo chunk (~4m); too short stalls → soft-fail 0 companies
            lockDuration: 5 * 60 * 1000,
            removeOnComplete: 100,
            removeOnFail: 50,
          });
        if (queued) {
          enqueued++;
        } else {
          if (method === 'search_engine') await discoverViaSearchEngine(chunk as any);
          else await discoverViaGooglePlaces(chunk as any);
          ranInline++;
        }
      }
    }
  }

  // If we capped mid-loop, shrink totalChunks so progress can reach 100%
  if (chunkIndex < totalChunks) {
    await (prisma as any).saDiscoveryGroup.update({
      where: { id: group.id },
      data: { totalChunks: Math.max(chunkIndex, enqueued + ranInline) },
    });
  }

  if (enqueued > 0) {
    await (prisma as any).saDiscoveryGroup.update({
      where: { id: group.id },
      data: { status: 'RUNNING' },
    });
  }

  return { enqueued, ranInline, chunks: enqueued + ranInline, discoveryGroupId: group.id, group };
}

export async function enqueueAnalyzeLead(companyId: number) {
  const queued = await addJob(
    'sa-analyze-lead',
    { companyId },
    {
      jobId: `sa-analyze-lead-${companyId}-${Date.now()}`,
      // Prefer analyze throughput when mixed with other automation jobs
      priority: 2,
      attempts: 2,
      backoff: { type: 'exponential', delay: 3000 },
    }
  );
  if (!queued) await analyzeLeadCompany(companyId);
  return queued;
}

/** Queue all analyze jobs; if Redis is down, run a small concurrent inline batch (avoid HTTP timeout). */
export async function enqueueBulkAnalyze(companyIds: number[]) {
  const ids = Array.from(new Set(companyIds.map(Number).filter(Boolean)));
  let queued = 0;
  const inlineIds: number[] = [];

  for (const id of ids) {
    const ok = await addJob(
      'sa-analyze-lead',
      { companyId: id },
      {
        jobId: `sa-analyze-lead-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        priority: 2,
        attempts: 2,
        backoff: { type: 'exponential', delay: 3000 },
      }
    );
    if (ok) queued++;
    else inlineIds.push(id);
  }

  let ranInline = 0;
  let inlineErrors = 0;
  // Cap inline work so the API responds; remaining stay for a later retry
  const INLINE_LIMIT = 8;
  const INLINE_CONCURRENCY = 2;
  const toRun = inlineIds.slice(0, INLINE_LIMIT);
  for (let i = 0; i < toRun.length; i += INLINE_CONCURRENCY) {
    const slice = toRun.slice(i, i + INLINE_CONCURRENCY);
    const results = await Promise.allSettled(slice.map((id) => analyzeLeadCompany(id)));
    for (const r of results) {
      if (r.status === 'fulfilled') ranInline++;
      else inlineErrors++;
    }
  }

  return {
    queued,
    ranInline,
    inlineErrors,
    deferredInline: Math.max(0, inlineIds.length - toRun.length),
    total: ids.length,
  };
}

export async function enqueueSendEmail(sentEmailId: number, delayMs = 0) {
  // Unique jobId so retries / re-queues are not blocked by a completed/delayed twin
  const queued = await addJob(
    'sa-send-email',
    { sentEmailId },
    {
      jobId: `sa-send-email-${sentEmailId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      delay: Math.max(0, delayMs),
      attempts: 3,
      backoff: { type: 'exponential', delay: 10_000 },
    }
  );
  if (!queued) {
    // Redis down: never fire multi-minute delays immediately — leave QUEUED for sweeper
    if (delayMs > 60_000) {
      console.warn(
        `[SalesAgent] Redis unavailable — email ${sentEmailId} stays QUEUED for ${Math.round(delayMs / 1000)}s`
      );
      return false;
    }
    await deliverSalesEmail(sentEmailId);
  }
  return queued;
}

export async function enqueueRetryEmail(sentEmailId: number) {
  const queued = await addJob(
    'sa-retry-email',
    { sentEmailId },
    { jobId: `sa-retry-email-${sentEmailId}-${Date.now()}` }
  );
  if (!queued) await retryFailedEmail(sentEmailId);
  return queued;
}

export async function enqueueSchedulerJob(jobId: number, delayMs = 0) {
  return addJob(
    'sa-run-scheduler-job',
    { jobId },
    { jobId: `sa-scheduler-${jobId}-${Date.now()}`, delay: delayMs }
  );
}

export async function enqueueSyncReplies() {
  const queued = await addJob(
    'sa-sync-replies',
    {},
    { jobId: `sa-sync-replies-${Date.now()}` }
  );
  if (!queued) {
    const { syncRepliesFromInbox } = await import('./reply-sync');
    return syncRepliesFromInbox();
  }
  return queued;
}

export async function ensureReplySyncScheduler() {
  try {
    await automationQueue.add(
      'sa-sync-replies',
      {},
      {
        jobId: 'sa-sync-replies-repeat',
        repeat: { every: 15 * 60 * 1000 },
      }
    );
    return true;
  } catch (error) {
    if (isRedisUnavailable(error)) {
      console.warn('[SalesAgent] Redis unavailable — reply sync scheduler not registered');
      return false;
    }
    throw error;
  }
}

/** Re-deliver campaign emails whose scheduledFor is due but Bull job may be missing. */
export async function sweepDueQueuedEmails(limit = 40): Promise<{ swept: number; errors: number }> {
  const due = await (prisma as any).saSentEmail.findMany({
    where: {
      deliveryStatus: { in: ['QUEUED', 'PENDING', 'RETRYING'] },
      OR: [{ scheduledFor: null }, { scheduledFor: { lte: new Date() } }],
    },
    orderBy: [{ scheduledFor: 'asc' }, { id: 'asc' }],
    take: limit,
    select: { id: true },
  });

  let swept = 0;
  let errors = 0;
  for (const row of due) {
    try {
      await deliverSalesEmail(row.id);
      swept++;
    } catch {
      errors++;
    }
  }
  return { swept, errors };
}

export async function ensureCampaignEmailSweeper() {
  try {
    // Every 2 minutes — recovers QUEUED rows if Bull delay jobs were lost
    await automationQueue.add(
      'sa-sweep-due-emails',
      {},
      {
        jobId: 'sa-sweep-due-emails-repeat',
        repeat: { every: 2 * 60 * 1000 },
      }
    );
    return true;
  } catch (error) {
    if (isRedisUnavailable(error)) {
      console.warn('[SalesAgent] Redis unavailable — email sweeper not registered');
      return false;
    }
    throw error;
  }
}

/** Register enabled SaSchedulerJob cron expressions as BullMQ repeatables. */
export async function ensureSaCronSchedulers() {
  try {
    const jobs = await (prisma as any).saSchedulerJob.findMany({
      where: { enabled: true, cronExpression: { not: null } },
      select: { id: true, cronExpression: true, timezone: true, name: true },
    });

    // Drop previous SA cron repeatables so edits/disables stick
    const repeatable = await automationQueue.getRepeatableJobs();
    for (const r of repeatable) {
      if (String(r.id || r.name || '').startsWith('sa-cron-') || String(r.key || '').includes('sa-run-scheduler-job')) {
        // Only remove our cron-keyed jobs (not one-shot)
        if (String(r.id || '').startsWith('sa-cron-')) {
          await automationQueue.removeRepeatableByKey(r.key);
        }
      }
    }

    for (const job of jobs) {
      const pattern = String(job.cronExpression || '').trim();
      if (!pattern) continue;
      await automationQueue.add(
        'sa-run-scheduler-job',
        { jobId: job.id },
        {
          jobId: `sa-cron-${job.id}`,
          repeat: {
            pattern,
            tz: job.timezone || 'UTC',
          },
        }
      );
    }
    return { registered: jobs.length };
  } catch (error) {
    if (isRedisUnavailable(error)) {
      console.warn('[SalesAgent] Redis unavailable — cron schedulers not registered');
      return { registered: 0 };
    }
    throw error;
  }
}

/** Re-sync a single scheduler job's cron after create/update/delete. */
export async function syncSaCronJob(jobId: number) {
  try {
    const repeatable = await automationQueue.getRepeatableJobs();
    for (const r of repeatable) {
      if (String(r.id || '') === `sa-cron-${jobId}`) {
        await automationQueue.removeRepeatableByKey(r.key);
      }
    }
    const job = await (prisma as any).saSchedulerJob.findUnique({
      where: { id: jobId },
      select: { id: true, enabled: true, cronExpression: true, timezone: true },
    });
    if (!job?.enabled || !job.cronExpression) return { registered: false };
    await automationQueue.add(
      'sa-run-scheduler-job',
      { jobId: job.id },
      {
        jobId: `sa-cron-${job.id}`,
        repeat: {
          pattern: String(job.cronExpression).trim(),
          tz: job.timezone || 'UTC',
        },
      }
    );
    return { registered: true };
  } catch (error) {
    if (isRedisUnavailable(error)) return { registered: false };
    throw error;
  }
}

/** Process sales-agent jobs inside automation-worker. */
export async function processSalesAgentAutomationJob(job: { name: string; data: any; id?: string }) {
  await saLog({
    category: 'job',
    action: `job_start_${job.name}`,
    message: `Starting ${job.name}`,
    details: job.data,
  });

  switch (job.name) {
    case 'sa-discover-places':
    case 'sa-discover-search': {
      const groupId = job.data?.discoveryGroupId;
      // Must exceed DuckDuckGo queries + harvest; 90s was soft-failing every chunk → 0 companies
      const DISCOVER_TIMEOUT_MS = 4 * 60 * 1000;
      try {
        const run =
          job.name === 'sa-discover-search'
            ? discoverViaSearchEngine(job.data)
            : discoverViaGooglePlaces(job.data);
        const result = await Promise.race([
          run,
          new Promise((_, reject) =>
            setTimeout(
              () => reject(new Error(`Discovery chunk timed out after ${DISCOVER_TIMEOUT_MS / 1000}s`)),
              DISCOVER_TIMEOUT_MS
            )
          ),
        ]);
        return result;
      } catch (err: any) {
        // Always advance group progress so UI never sits forever at e.g. 23%
        if (groupId) {
          const { recordDiscoveryChunkResult } = await import('./groups');
          await recordDiscoveryChunkResult(groupId, {
            created: 0,
            skipped: 0,
            leads: [],
            failed: true,
          });
        }
        await saLog({
          level: 'warn',
          category: 'job',
          action: 'discover_chunk_soft_fail',
          message: err?.message || 'Discovery chunk failed — no leads created for this search',
          details: { groupId, name: job.name, data: job.data },
          success: false,
        });
        // Soft-fail: do not rethrow — avoids stall/retry loops that freeze progress
        return {
          created: 0,
          skipped: 0,
          softFailed: true,
          error: err?.message || 'Discovery chunk failed',
        };
      }
    }
    case 'sa-discover-multi':
      return discoverMultiLocation(job.data);
    case 'sa-analyze-lead': {
      try {
        return await analyzeLeadCompany(job.data.companyId);
      } catch (err: any) {
        try {
          await (prisma as any).saLeadCompany.update({
            where: { id: job.data.companyId },
            data: {
              crawlStatus: 'failed',
              crawlError: String(err?.message || 'Analyze failed').slice(0, 500),
              lastCrawledAt: new Date(),
            },
          });
        } catch {
          /* lead may have been deleted */
        }
        await saLog({
          level: 'warn',
          category: 'ai',
          action: 'analyze_job_soft_fail',
          message: err?.message || 'Analyze failed',
          entityType: 'SaLeadCompany',
          entityId: job.data.companyId,
          success: false,
        });
        return { companyId: job.data.companyId, skipped: true, error: err?.message };
      }
    }
    case 'sa-send-email':
      return deliverSalesEmail(job.data.sentEmailId);
    case 'sa-retry-email':
      return retryFailedEmail(job.data.sentEmailId);
    case 'sa-sync-replies': {
      const { syncRepliesFromInbox } = await import('./reply-sync');
      return syncRepliesFromInbox();
    }
    case 'sa-sweep-due-emails':
      return sweepDueQueuedEmails();
    case 'sa-autopilot-tick': {
      const { runAutopilotContinuousTick } = await import('./autopilot');
      return runAutopilotContinuousTick();
    }
    case 'sa-run-scheduler-job': {
      const schedulerJob = await (prisma as any).saSchedulerJob.findUnique({
        where: { id: job.data.jobId },
      });
      if (!schedulerJob || !schedulerJob.enabled) return { skipped: true };
      const run = await (prisma as any).saSchedulerRun.create({
        data: { jobId: schedulerJob.id, status: 'running' },
      });
      try {
        const config = schedulerJob.config ? JSON.parse(schedulerJob.config) : {};
        let result: unknown = null;
        if (schedulerJob.jobType === 'lead_discovery') {
          // Queue chunked discovery so the worker stays responsive while admin is offline
          const methods =
            Array.isArray(config.methods) && config.methods.length
              ? config.methods
              : [config.method || 'google_places'];
          result = await enqueueMultiDiscovery({
            methods,
            method: methods[0],
            keywords: config.keywords || (config.keyword ? [config.keyword] : ['cleaning company']),
            countries: config.countries || (config.country ? [config.country] : []),
            cities: config.cities || (config.city ? [config.city] : []),
            maxResults: config.maxResults,
            userId: config.userId,
            campaignId: config.campaignId,
            groupLabel: config.groupLabel || `Scheduled · ${schedulerJob.name}`,
            profileOnly: !!config.profileOnly,
          });
        } else if (schedulerJob.jobType === 'website_analysis') {
          const leads = await (prisma as any).saLeadCompany.findMany({
            where: { status: 'NEW', hasWebsite: true },
            take: config.limit || 10,
            select: { id: true },
          });
          for (const lead of leads) await analyzeLeadCompany(lead.id);
          result = { analyzed: leads.length };
        } else if (schedulerJob.jobType === 'email_sending') {
          const pending = await (prisma as any).saSentEmail.findMany({
            where: {
              deliveryStatus: { in: ['QUEUED', 'PENDING'] },
              OR: [{ scheduledFor: null }, { scheduledFor: { lte: new Date() } }],
            },
            take: config.limit || 20,
          });
          for (const email of pending) await deliverSalesEmail(email.id);
          result = { sent: pending.length };
        }
        await (prisma as any).saSchedulerRun.update({
          where: { id: run.id },
          data: { status: 'completed', finishedAt: new Date(), result: JSON.stringify(result) },
        });
        await (prisma as any).saSchedulerJob.update({
          where: { id: schedulerJob.id },
          data: { lastRunAt: new Date() },
        });
        return result;
      } catch (err: any) {
        await (prisma as any).saSchedulerRun.update({
          where: { id: run.id },
          data: { status: 'failed', finishedAt: new Date(), error: err.message },
        });
        throw err;
      }
    }
    default:
      return null;
  }
}

/** @deprecated Separate worker removed — jobs run via automation-worker. */
export function initializeSalesAgentWorker() {
  console.warn(
    '[SalesAgent] initializeSalesAgentWorker is a no-op; jobs use tidyflow-automation via automation-worker'
  );
  return null;
}
