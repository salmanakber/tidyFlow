/**
 * Offline autopilot: after a discovery group finishes, analyze + email.
 * Continuous mode: when the current email queue for the campaign is drained,
 * find a fresh small batch of leads and queue them again.
 */
import prisma from '@/lib/prisma';
import {
  getSalesAgentAIConfig,
  getSetting,
  getSettingsByCategory,
  upsertSetting,
} from './config';
import { enqueueBulkAnalyze, enqueueMultiDiscovery } from './queue';
import { appendGroupLeadsToCampaignSelected } from './groups';
import { queueCampaignEmails } from './campaign-queue';
import { saLog } from './logger';
import { automationQueue } from '@/lib/automation-queue';

export async function getAutopilotCampaignId(): Promise<number | null> {
  const cfg = await getSalesAgentAIConfig();
  if (cfg.autopilotCampaignId && cfg.autopilotCampaignId > 0) return cfg.autopilotCampaignId;
  const raw = await getSetting('autopilot_campaign_id');
  const id = Number(raw || 0);
  return id > 0 ? id : null;
}

export async function isAutopilotPaused(): Promise<boolean> {
  const v = await getSetting('autopilot_paused');
  return v === 'true';
}

export async function getAutopilotFindProfile(): Promise<{
  continuous: boolean;
  keywords: string[];
  countries: string[];
  cities: string[];
  citiesByCountry: Record<string, string[]> | null;
  method: 'search_engine' | 'google_places';
  maxResults: number;
}> {
  const behaviour = await getSettingsByCategory('behaviour');
  const parseList = (raw: string) =>
    String(raw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  let citiesByCountry: Record<string, string[]> | null = null;
  try {
    const raw = behaviour.autopilot_cities_by_country;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') citiesByCountry = parsed;
    }
  } catch {
    citiesByCountry = null;
  }

  return {
    continuous: (behaviour.autopilot_continuous || 'false') === 'true',
    keywords: parseList(behaviour.autopilot_keywords || 'cleaning company, commercial cleaning'),
    countries: parseList(behaviour.autopilot_countries || 'United Kingdom'),
    cities: parseList(behaviour.autopilot_cities || ''),
    citiesByCountry,
    method:
      behaviour.autopilot_method === 'google_places' ? 'google_places' : 'search_engine',
    maxResults: Math.min(20, Math.max(5, parseInt(behaviour.autopilot_max_results || '12', 10))),
  };
}

export async function runAutopilotForCompletedGroup(groupId: number): Promise<{
  analyzed: number;
  emailed: boolean;
  campaignId: number | null;
  queueSummary?: unknown;
}> {
  if (await isAutopilotPaused()) {
    return { analyzed: 0, emailed: false, campaignId: null };
  }

  const ai = await getSalesAgentAIConfig();
  const result: {
    analyzed: number;
    emailed: boolean;
    campaignId: number | null;
    queueSummary?: unknown;
  } = { analyzed: 0, emailed: false, campaignId: null };

  const members = await (prisma as any).saDiscoveryGroupMember.findMany({
    where: { groupId },
    select: {
      company: {
        select: {
          id: true,
          hasWebsite: true,
          website: true,
          email: true,
          leadScore: true,
          crawlStatus: true,
        },
      },
    },
    take: 2000,
  });

  const leads = members.map((m: any) => m.company).filter(Boolean);

  if (ai.autoAnalyze) {
    const toAnalyze = leads
      .filter(
        (l: any) =>
          (l.hasWebsite || l.website) &&
          l.leadScore == null &&
          l.crawlStatus !== 'running'
      )
      .map((l: any) => l.id);
    if (toAnalyze.length) {
      await enqueueBulkAnalyze(toAnalyze.slice(0, 80));
      result.analyzed = Math.min(toAnalyze.length, 80);
    }
  }

  if (ai.autoEmailGeneration) {
    const campaignId = await getAutopilotCampaignId();
    result.campaignId = campaignId;
    if (campaignId) {
      try {
        await appendGroupLeadsToCampaignSelected({
          campaignId,
          discoveryGroupId: groupId,
        });
        const queueSummary = await queueCampaignEmails(campaignId, 0, {
          onlyMissing: true,
        });
        result.emailed = true;
        result.queueSummary = queueSummary;
      } catch (err: any) {
        await saLog({
          level: 'warn',
          category: 'campaign',
          action: 'autopilot_email_failed',
          message: err?.message || 'Autopilot email queue failed',
          entityType: 'SaDiscoveryGroup',
          entityId: groupId,
          success: false,
          details: { campaignId },
        });
      }
    }
  }

  await saLog({
    category: 'job',
    action: 'autopilot_group_complete',
    message: `Autopilot after group ${groupId}: analyze=${result.analyzed} email=${result.emailed}`,
    entityType: 'SaDiscoveryGroup',
    entityId: groupId,
    details: result,
  });

  return result;
}

async function countDiscoverJobsImmediate(): Promise<{
  total: number;
  waiting: number;
  active: number;
  delayed: number;
  hungActive: number;
}> {
  try {
    const [waiting, active, delayed] = await Promise.all([
      automationQueue.getJobs(['waiting'], 0, 300),
      automationQueue.getJobs(['active'], 0, 50),
      automationQueue.getJobs(['delayed'], 0, 300),
    ]);
    const isFind = (j: { name?: string | null }) =>
      String(j.name || '').startsWith('sa-discover');
    const w = waiting.filter(isFind);
    const a = active.filter(isFind);
    const d = delayed.filter(isFind);
    const hungActive = a.filter((j) => {
      const started = j.processedOn || j.timestamp || 0;
      return started > 0 && Date.now() - started > 5 * 60 * 1000;
    }).length;
    return {
      total: w.length + a.length + d.length,
      waiting: w.length,
      active: a.length,
      delayed: d.length,
      hungActive,
    };
  } catch {
    return { total: 0, waiting: 0, active: 0, delayed: 0, hungActive: 0 };
  }
}

/**
 * Continuous loop tick (runs on the worker every ~2 min while Autopilot is on):
 * 0) Self-heal hung/delayed find jobs + ghost groups (no admin clicks)
 * 1) Queue email-ready leads into the campaign
 * 2) When quiet → start a small new find (or inline if queue still locked)
 */
export async function runAutopilotContinuousTick(): Promise<{
  skipped?: string;
  queuedEmails?: unknown;
  startedFind?: boolean;
  inlineFind?: boolean;
  healed?: unknown;
  discoveryGroupId?: number;
  created?: number;
}> {
  if (await isAutopilotPaused()) {
    return { skipped: 'paused' };
  }

  const ai = await getSalesAgentAIConfig();
  const profile = await getAutopilotFindProfile();
  if (!profile.continuous) {
    return { skipped: 'continuous_off' };
  }
  if (!ai.autoEmailGeneration && !ai.autoAnalyze) {
    return { skipped: 'no_auto_flags' };
  }

  const campaignId = await getAutopilotCampaignId();
  if (!campaignId) {
    return { skipped: 'no_campaign' };
  }

  // 0) Self-heal — Autopilot must not need "Clear stuck" / "Find now"
  let healed: unknown = null;
  try {
    const { autoHealFindPipeline } = await import('./queue-control');
    const { reconcileStuckDiscoveryGroups } = await import('./groups');
    healed = await autoHealFindPipeline();
    await reconcileStuckDiscoveryGroups().catch(() => undefined);
  } catch (err: any) {
    await saLog({
      level: 'warn',
      category: 'job',
      action: 'autopilot_heal_failed',
      message: err?.message || 'Autopilot auto-heal failed',
    });
  }

  // 1) Push any unused email-ready leads into the campaign outbox
  let queuedEmails: unknown = null;
  if (ai.autoEmailGeneration) {
    const ready = await (prisma as any).saLeadCompany.findMany({
      where: {
        email: { not: null },
        OR: [{ campaignId: null }, { campaignId }],
        emailSentCount: 0,
      },
      select: { id: true },
      take: 200,
      orderBy: { createdAt: 'desc' },
    });

    if (ready.length) {
      const campaign = await (prisma as any).saCampaign.findUnique({
        where: { id: campaignId },
        select: { discoveryConfig: true },
      });
      let cfg: any = {};
      try {
        cfg =
          typeof campaign?.discoveryConfig === 'string'
            ? JSON.parse(campaign.discoveryConfig || '{}')
            : campaign?.discoveryConfig || {};
      } catch {
        cfg = {};
      }
      const existing = Array.isArray(cfg.selectedLeadIds)
        ? cfg.selectedLeadIds.map(Number).filter(Boolean)
        : [];
      const merged = Array.from(new Set([...existing, ...ready.map((r: any) => r.id)]));
      await (prisma as any).saCampaign.update({
        where: { id: campaignId },
        data: {
          discoveryConfig: JSON.stringify({
            ...cfg,
            audience: 'selected_leads',
            skipDiscovery: true,
            selectedLeadIds: merged,
          }),
          status: 'RUNNING',
        },
      });
      queuedEmails = await queueCampaignEmails(campaignId, 0, { onlyMissing: true });
    }
  }

  const pendingOutbox = await (prisma as any).saSentEmail.count({
    where: {
      campaignId,
      deliveryStatus: { in: ['QUEUED', 'PENDING', 'RETRYING'] },
    },
  });

  const discover = await countDiscoverJobsImmediate();
  const runningGroups = await (prisma as any).saDiscoveryGroup.count({
    where: { status: { in: ['RUNNING', 'QUEUED'] } },
  });

  // Healthy find still running — wait (do not pile more jobs)
  const healthyFindBusy =
    discover.total > 0 &&
    discover.delayed === 0 &&
    discover.hungActive === 0 &&
    runningGroups > 0;

  if (pendingOutbox > 15 || healthyFindBusy) {
    await saLog({
      category: 'job',
      action: 'autopilot_tick_wait',
      message: `Continuous wait — outbox=${pendingOutbox} discover=${discover.total} groups=${runningGroups}`,
      details: { pendingOutbox, discover, runningGroups, queuedEmails, healed },
    });
    return { skipped: 'busy', queuedEmails, healed };
  }

  // Queue still locked after heal → find inline so Autopilot keeps producing leads
  if (discover.total > 0 || runningGroups > 0) {
    const inline = await runAutopilotFindNowInline();
    await saLog({
      category: 'job',
      action: 'autopilot_tick_inline_find',
      message: `Continuous inline find — created=${inline.created || 0} error=${inline.error || ''}`,
      details: { inline, discover, healed },
    });
    if ((inline.created || 0) > 0) {
      if (ai.autoAnalyze && inline.discoveryGroupId) {
        try {
          const { enqueueBulkAnalyze } = await import('./queue');
          const members = await (prisma as any).saDiscoveryGroupMember.findMany({
            where: { groupId: inline.discoveryGroupId },
            select: { companyId: true },
            take: 40,
          });
          const ids = members.map((m: any) => m.companyId).filter(Boolean);
          if (ids.length) await enqueueBulkAnalyze(ids);
        } catch {
          /* non-fatal */
        }
      }
      if (ai.autoEmailGeneration) {
        try {
          queuedEmails = await queueCampaignEmails(campaignId, 0, { onlyMissing: true });
        } catch {
          /* non-fatal */
        }
      }
    }
    return {
      startedFind: true,
      inlineFind: true,
      created: inline.created || 0,
      discoveryGroupId: inline.discoveryGroupId,
      queuedEmails,
      healed,
      skipped: inline.error,
    };
  }

  if (!profile.keywords.length) {
    return { skipped: 'no_keywords', queuedEmails, healed };
  }

  // Keep batches small — never 5000+ chunks
  const keywords = profile.keywords.slice(0, 3);
  const countries = profile.countries.slice(0, 2);
  // Prefer country-bound cities — never Manchester × United States
  let citiesByCountry = profile.citiesByCountry;
  if (citiesByCountry) {
    const clipped: Record<string, string[]> = {};
    for (const c of countries) {
      const list =
        citiesByCountry[c] ||
        citiesByCountry[
          Object.keys(citiesByCountry).find((k) => k.toLowerCase() === c.toLowerCase()) || ''
        ];
      if (Array.isArray(list) && list.length) clipped[c] = list.slice(0, 3);
    }
    citiesByCountry = Object.keys(clipped).length ? clipped : null;
  }
  const cities = profile.cities.slice(0, 6);

  // Places without a key always soft-fails → 0 companies; fall back to web search
  let method = profile.method;
  if (method === 'google_places') {
    const disc = await import('./config').then((m) => m.getDiscoveryConfig());
    if (!disc.googlePlacesApiKey) {
      method = 'search_engine';
      await saLog({
        level: 'warn',
        category: 'job',
        action: 'autopilot_places_fallback_search',
        message: 'No Places API key — Autopilot find using web search instead',
      });
    }
  }

  const queued = await enqueueMultiDiscovery({
    methods: [method],
    method,
    keywords,
    countries,
    cities: cities.length ? cities : undefined,
    citiesByCountry: citiesByCountry || undefined,
    maxResults: profile.maxResults,
    groupLabel: `Autopilot · ${new Date().toISOString().slice(0, 16)}`,
    campaignId,
    // DuckDuckGo → save company sites first; email harvest optional (like Manual Find)
    lean: method === 'search_engine',
  });

  await saLog({
    category: 'job',
    action: 'autopilot_tick_find',
    message: `Continuous find started — ${keywords.join(', ')}`,
    details: { queued, keywords, countries, cities, campaignId, healed },
  });

  return {
    startedFind: true,
    discoveryGroupId: queued?.discoveryGroupId,
    queuedEmails,
    healed,
  };
}

/**
 * Run one small search-engine find inline (no Bull queue).
 * Used when the worker queue is hung so admin can still get leads.
 */
export async function runAutopilotFindNowInline(): Promise<{
  created: number;
  skipped: number;
  error?: string;
  keyword?: string;
  country?: string;
  city?: string;
  discoveryGroupId?: number;
}> {
  const campaignId = await getAutopilotCampaignId();
  const profile = await getAutopilotFindProfile();
  const keyword = profile.keywords[0] || 'commercial cleaning';
  const country = profile.countries[0] || 'United Kingdom';
  let city: string | undefined;
  if (profile.citiesByCountry?.[country]?.[0]) {
    city = profile.citiesByCountry[country][0];
  } else if (profile.cities[0]) {
    const { cityBelongsToCountry } = await import('./location-pairs');
    city = cityBelongsToCountry(profile.cities[0], country) ? profile.cities[0] : undefined;
  }

  const { createDiscoveryGroup } = await import('./groups');
  const group = await createDiscoveryGroup({
    method: 'search_engine',
    countries: [country],
    cities: city ? [city] : [],
    keywords: [keyword],
    totalChunks: 1,
    status: 'RUNNING',
    label: `Inline find · ${new Date().toISOString().slice(0, 16)}`,
  });

  try {
    const { discoverViaSearchEngine } = await import('./discovery');
    const result = await discoverViaSearchEngine({
      keyword,
      country,
      city,
      maxResults: Math.min(12, profile.maxResults || 12),
      campaignId: campaignId || undefined,
      discoveryGroupId: group.id,
      lean: true,
    });

    if (campaignId && (result.created || 0) > 0) {
      const { appendGroupLeadsToCampaignSelected } = await import('./groups');
      await appendGroupLeadsToCampaignSelected({
        campaignId,
        discoveryGroupId: group.id,
      });
    }

    await (prisma as any).saDiscoveryGroup.update({
      where: { id: group.id },
      data: {
        status: 'COMPLETED',
        completedChunks: 1,
        createdCount: result.created || 0,
        skippedCount: result.skipped || 0,
      },
    });

    return {
      created: result.created || 0,
      skipped: result.skipped || 0,
      keyword,
      country,
      city,
      discoveryGroupId: group.id,
    };
  } catch (err: any) {
    await (prisma as any).saDiscoveryGroup.update({
      where: { id: group.id },
      data: { status: 'STOPPED', completedChunks: 1 },
    });
    return {
      created: 0,
      skipped: 0,
      error: err?.message || 'Inline find failed',
      keyword,
      country,
      city,
      discoveryGroupId: group.id,
    };
  }
}

export async function ensureAutopilotTicker() {
  try {
    // Drop stale 10‑min repeatable if present, then register a 2‑min loop
    try {
      const repeatables = await automationQueue.getRepeatableJobs();
      for (const r of repeatables) {
        if (r.name === 'sa-autopilot-tick' || r.id === 'sa-autopilot-tick-repeat') {
          await automationQueue.removeRepeatableByKey(r.key);
        }
      }
    } catch {
      /* ignore */
    }
    await automationQueue.add(
      'sa-autopilot-tick',
      {},
      {
        jobId: 'sa-autopilot-tick-repeat',
        repeat: { every: 2 * 60 * 1000 },
      }
    );
    return true;
  } catch (error: any) {
    if (error?.code === 'ECONNREFUSED' || error?.message?.includes('ECONNREFUSED')) {
      console.warn('[SalesAgent] Redis unavailable — autopilot ticker not registered');
      return false;
    }
    throw error;
  }
}

/** Persist continuous find profile from Autopilot UI */
export async function saveAutopilotFindProfile(
  input: {
    continuous?: boolean;
    keywords?: string;
    countries?: string;
    cities?: string;
    citiesByCountry?: Record<string, string[]> | string | null;
    method?: string;
    maxResults?: number | string;
    paused?: boolean;
  },
  userId?: number
) {
  const entries: Array<{ key: string; value: string; category: 'behaviour' }> = [];
  if (input.continuous !== undefined) {
    entries.push({
      key: 'autopilot_continuous',
      value: String(!!input.continuous),
      category: 'behaviour',
    });
  }
  if (input.keywords !== undefined) {
    entries.push({ key: 'autopilot_keywords', value: String(input.keywords), category: 'behaviour' });
  }
  if (input.countries !== undefined) {
    entries.push({
      key: 'autopilot_countries',
      value: String(input.countries),
      category: 'behaviour',
    });
  }
  if (input.cities !== undefined) {
    entries.push({ key: 'autopilot_cities', value: String(input.cities), category: 'behaviour' });
  }
  if (input.citiesByCountry !== undefined) {
    entries.push({
      key: 'autopilot_cities_by_country',
      value:
        typeof input.citiesByCountry === 'string'
          ? input.citiesByCountry
          : JSON.stringify(input.citiesByCountry || {}),
      category: 'behaviour',
    });
  }
  if (input.method !== undefined) {
    entries.push({ key: 'autopilot_method', value: String(input.method), category: 'behaviour' });
  }
  if (input.maxResults !== undefined) {
    entries.push({
      key: 'autopilot_max_results',
      value: String(input.maxResults),
      category: 'behaviour',
    });
  }
  if (input.paused !== undefined) {
    entries.push({
      key: 'autopilot_paused',
      value: String(!!input.paused),
      category: 'behaviour',
    });
  }
  for (const e of entries) {
    await upsertSetting(e.key, e.value, e.category, { updatedById: userId });
  }
}

/** Live Autopilot dashboard: leads found, emails sent, who, find progress */
export async function getAutopilotLiveStatus() {
  const paused = await isAutopilotPaused();
  const profile = await getAutopilotFindProfile();
  const campaignId = await getAutopilotCampaignId();
  const ai = await getSalesAgentAIConfig();

  let discoverBusy = 0;
  let analyzeBusy = 0;
  let stuckActive = 0;
  try {
    const discover = await countDiscoverJobsImmediate();
    discoverBusy = discover.total;
    const [waiting, active] = await Promise.all([
      automationQueue.getJobs(['waiting'], 0, 200),
      automationQueue.getJobs(['active'], 0, 50),
    ]);
    const isSa = (name?: string | null) => String(name || '').startsWith('sa-');
    analyzeBusy =
      waiting.filter((j) => String(j.name || '').startsWith('sa-analyze')).length +
      active.filter((j) => String(j.name || '').startsWith('sa-analyze')).length;
    stuckActive =
      discover.hungActive +
      active.filter((j) => {
        if (!isSa(j.name) || String(j.name || '').startsWith('sa-discover')) return false;
        const age = j.processedOn ? Date.now() - j.processedOn : 0;
        return age > 5 * 60 * 1000;
      }).length;
  } catch {
    /* redis down */
  }

  const activeGroup = await (prisma as any).saDiscoveryGroup.findFirst({
    where: { status: { in: ['RUNNING', 'QUEUED'] } },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      label: true,
      status: true,
      completedChunks: true,
      totalChunks: true,
      createdCount: true,
      skippedCount: true,
    },
  });

  if (!campaignId) {
    return {
      paused,
      continuous: profile.continuous,
      campaignId: null,
      campaign: null,
      leadsFound: 0,
      emailsSent: 0,
      emailsQueued: 0,
      emailsFailed: 0,
      discoverBusy,
      analyzeBusy,
      stuckActive,
      find: activeGroup
        ? {
            label: activeGroup.label,
            status: activeGroup.status,
            completedChunks: activeGroup.completedChunks || 0,
            totalChunks: activeGroup.totalChunks || 0,
            companiesSaved: activeGroup.createdCount || 0,
            skipped: activeGroup.skippedCount || 0,
            pct:
              activeGroup.totalChunks > 0
                ? Math.min(
                    100,
                    Math.round(
                      ((activeGroup.completedChunks || 0) / activeGroup.totalChunks) * 100
                    )
                  )
                : 0,
          }
        : null,
      recentLeads: [],
      workerOnline: discoverBusy >= 0,
      autoAnalyze: ai.autoAnalyze,
      autoEmail: ai.autoEmailGeneration,
    };
  }

  const campaign = await (prisma as any).saCampaign.findUnique({
    where: { id: campaignId },
    select: {
      id: true,
      name: true,
      status: true,
      emailsSent: true,
      discoveryConfig: true,
      _count: { select: { leads: true, sentEmails: true } },
    },
  });

  let selectedIds: number[] = [];
  try {
    const cfg =
      typeof campaign?.discoveryConfig === 'string'
        ? JSON.parse(campaign.discoveryConfig || '{}')
        : campaign?.discoveryConfig || {};
    selectedIds = Array.isArray(cfg.selectedLeadIds)
      ? cfg.selectedLeadIds.map(Number).filter(Boolean)
      : [];
  } catch {
    selectedIds = [];
  }

  const [leadsFound, emailsSent, emailsQueued, emailsFailed, recentLeads, softFails] =
    await Promise.all([
      (prisma as any).saLeadCompany.count({
        where: {
          OR: [{ campaignId }, ...(selectedIds.length ? [{ id: { in: selectedIds } }] : [])],
        },
      }),
      (prisma as any).saSentEmail.count({
        where: {
          campaignId,
          deliveryStatus: { in: ['SENT', 'DELIVERED', 'OPENED'] },
        },
      }),
      (prisma as any).saSentEmail.count({
        where: {
          campaignId,
          deliveryStatus: { in: ['QUEUED', 'PENDING', 'RETRYING'] },
        },
      }),
      (prisma as any).saSentEmail.count({
        where: {
          campaignId,
          deliveryStatus: { in: ['FAILED', 'BOUNCED'] },
        },
      }),
      (prisma as any).saLeadCompany.findMany({
        where: {
          OR: [{ campaignId }, ...(selectedIds.length ? [{ id: { in: selectedIds } }] : [])],
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          name: true,
          email: true,
          city: true,
          country: true,
          status: true,
          emailSentCount: true,
          createdAt: true,
          discoveryKeyword: true,
        },
      }),
      (prisma as any).saSystemLog.findMany({
        where: {
          action: { in: ['discover_chunk_soft_fail', 'multi_discovery_part_failed', 'search_new_api_failed'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { message: true, action: true, createdAt: true },
      }),
    ]);

  const find = activeGroup
    ? {
        label: activeGroup.label,
        status: activeGroup.status,
        completedChunks: activeGroup.completedChunks || 0,
        totalChunks: activeGroup.totalChunks || 0,
        companiesSaved: activeGroup.createdCount || 0,
        skipped: activeGroup.skippedCount || 0,
        pct:
          activeGroup.totalChunks > 0
            ? Math.min(
                100,
                Math.round(((activeGroup.completedChunks || 0) / activeGroup.totalChunks) * 100)
              )
            : 0,
      }
    : null;

  return {
    paused,
    continuous: profile.continuous,
    campaignId,
    campaign: campaign
      ? {
          id: campaign.id,
          name: campaign.name,
          status: campaign.status,
          emailsSentCounter: campaign.emailsSent || 0,
        }
      : null,
    leadsFound,
    emailsSent: Math.max(emailsSent, Number(campaign?.emailsSent) || 0),
    emailsQueued,
    emailsFailed,
    discoverBusy,
    analyzeBusy,
    stuckActive,
    find,
    recentLeads,
    lastErrors: (softFails || []).map((l: any) => l.message).filter(Boolean).slice(0, 3),
    workerOnline: true,
    autoAnalyze: ai.autoAnalyze,
    autoEmail: ai.autoEmailGeneration,
  };
}
