import prisma from '@/lib/prisma';
import { logAIUsage } from '@/lib/subscription';
import { creditsFromTokens, estimateCostCents } from './budget';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { isAiCoownerEnabled, isAiCoownerGloballyEnabled } from './flags';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { createCoownerLlmAdapter, type LlmAdapter } from './llm-adapter';
import { getCoownerPlatformSettings } from './platform-settings';
import { createPrismaRuntime } from './prisma-runtime';
import { requireCompanyId } from './scope';
import { companyLocalClock, dateOnlyUtc } from './time';
import { getCompanySupplyForecast } from '@/lib/supply-forecast';

const DONE = new Set(['COMPLETED', 'APPROVED', 'ARCHIVED']);
const PHOTO_STATUSES = new Set(['SUBMITTED', 'COMPLETED', 'QA_REVIEW', 'APPROVED']);

export type BriefingStats = {
  date: string;
  timezone: string;
  jobsToday: number;
  completed: number;
  inProgress: number;
  unassigned: number;
  late: number;
  missingPhotos: number;
  openIssues: number;
  lowSupplies: number;
  revenuePaidCents: number;
};

export function fallbackNarrative(stats: BriefingStats): string {
  return [
    `Today has ${stats.jobsToday} jobs: ${stats.completed} done, ${stats.inProgress} in progress.`,
    `${stats.late} look late and ${stats.unassigned} are still unassigned.`,
    `${stats.missingPhotos} finished jobs are missing photos, ${stats.openIssues} issues are open, and ${stats.lowSupplies} supplies are low.`,
  ].join(' ');
}

export async function computeBriefingStats(companyId: number, now = new Date()): Promise<BriefingStats> {
  const scoped = requireCompanyId(companyId);
  const guardrails = await getOrCreateCompanyGuardrails(scoped);
  const clock = companyLocalClock(guardrails.timezone, now);
  const dayStart = new Date(`${clock.dateKey}T00:00:00.000Z`);
  const dayEnd = new Date(`${clock.dateKey}T23:59:59.999Z`);

  const [tasks, issues, supplies, invoices] = await Promise.all([
    prisma.task.findMany({
      where: { companyId: scoped, scheduledDate: { gte: dayStart, lte: dayEnd } },
      select: {
        id: true,
        status: true,
        scheduledDate: true,
        assignedUserId: true,
        estimatedDurationMinutes: true,
        photos: { select: { id: true, photoType: true } },
      },
    }),
    prisma.note.count({
      where: {
        noteType: 'issue',
        status: { in: ['OPEN', 'IN_PROGRESS'] },
        OR: [{ task: { companyId: scoped } }, { property: { companyId: scoped } }],
      },
    }),
    getCompanySupplyForecast(scoped),
    prisma.clientInvoice.findMany({
      where: { companyId: scoped, status: 'PAID' },
      select: { totalAmount: true },
      take: 200,
    }),
  ]);

  const completed = tasks.filter((task) => DONE.has(task.status)).length;
  const inProgress = tasks.filter((task) => task.status === 'IN_PROGRESS').length;
  const unassigned = tasks.filter((task) => !task.assignedUserId).length;
  const late = tasks.filter((task) => {
    if (!task.scheduledDate || DONE.has(task.status)) return false;
    const end =
      task.scheduledDate.getTime() + Math.max(30, task.estimatedDurationMinutes || 60) * 60 * 1000;
    return end < now.getTime();
  }).length;
  const missingPhotos = tasks.filter(
    (task) => PHOTO_STATUSES.has(task.status) && task.photos.length === 0
  ).length;
  const lowSupplies = supplies.items.filter((item) => item.status !== 'ok').length;
  const revenuePaidCents = invoices.reduce(
    (sum, invoice) => sum + Math.round(Number(invoice.totalAmount || 0) * 100),
    0
  );

  return {
    date: clock.dateKey,
    timezone: guardrails.timezone,
    jobsToday: tasks.length,
    completed,
    inProgress,
    unassigned,
    late,
    missingPhotos,
    openIssues: issues,
    lowSupplies,
    revenuePaidCents,
  };
}

export async function getCachedBriefing(companyId: number, dateKey: string) {
  const scoped = requireCompanyId(companyId);
  return prisma.coownerBriefing.findUnique({
    where: { companyId_date: { companyId: scoped, date: dateOnlyUtc(dateKey) } },
  });
}

async function writeNarrative(input: {
  stats: BriefingStats;
  adapter?: LlmAdapter;
  allowLlm: boolean;
}): Promise<{ narrative: string; tokensIn: number; tokensOut: number }> {
  if (!input.allowLlm) {
    return { narrative: fallbackNarrative(input.stats), tokensIn: 0, tokensOut: 0 };
  }
  const settings = await getCoownerPlatformSettings();
  const adapter = input.adapter || createCoownerLlmAdapter(settings);
  try {
    const turn = await adapter.complete({
      messages: [
        {
          role: 'system',
          content:
            'Write a 2-3 sentence operations briefing from the JSON facts only. Do not invent numbers. Speak as the company AI manager.',
        },
        { role: 'user', content: JSON.stringify(input.stats) },
      ],
      tools: [],
      modelTier: 'lite',
      purpose: 'background',
      maxTokens: 220,
    });
    return {
      narrative: (turn.text || '').trim() || fallbackNarrative(input.stats),
      tokensIn: turn.tokensIn,
      tokensOut: turn.tokensOut,
    };
  } catch {
    return { narrative: fallbackNarrative(input.stats), tokensIn: 0, tokensOut: 0 };
  }
}

export async function generateDailyBriefing(input: {
  companyId: number;
  now?: Date;
  force?: boolean;
  adapter?: LlmAdapter;
}): Promise<{ created: boolean; date: string; narrative: string | null }> {
  const companyId = requireCompanyId(input.companyId);
  const now = input.now || new Date();
  const settings = await getCoownerPlatformSettings();
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { aiCoownerEnabled: true, planTier: true },
  });
  if (
    !isAiCoownerEnabled({
      companyEnabled: company?.aiCoownerEnabled,
      platformEnabled: settings.platformEnabled,
    }) ||
    !(await getAiWorkforcePlanAllowance(company?.planTier)).enabled ||
    !settings.briefingEnabled
  ) {
    return { created: false, date: '', narrative: null };
  }

  const guardrails = await getOrCreateCompanyGuardrails(companyId);
  const clock = companyLocalClock(guardrails.timezone, now);
  const existing = await getCachedBriefing(companyId, clock.dateKey);
  if (existing && !input.force) {
    return { created: false, date: clock.dateKey, narrative: existing.narrative };
  }
  if (!input.force && clock.hour < guardrails.briefingHour) {
    return { created: false, date: clock.dateKey, narrative: existing?.narrative || null };
  }

  const stats = await computeBriefingStats(companyId, now);
  const runtime = createPrismaRuntime();
  const agent = await prisma.coownerAgent.findFirst({
    where: { companyId, status: 'active', name: { not: 'TidyFlow MCP' } },
    orderBy: { id: 'asc' },
  });
  let allowLlm = true;
  if (agent) {
    const record = await runtime.getAgent(companyId, agent.id);
    if (record) {
      const budget = await runtime.getBudget(companyId, record);
      allowLlm = !budget.exceeded;
    }
  }

  const written = await writeNarrative({ stats, adapter: input.adapter, allowLlm });
  await prisma.coownerBriefing.upsert({
    where: { companyId_date: { companyId, date: dateOnlyUtc(clock.dateKey) } },
    create: {
      companyId,
      date: dateOnlyUtc(clock.dateKey),
      summary: stats,
      narrative: written.narrative,
      generatedAt: now,
    },
    update: {
      summary: stats,
      narrative: written.narrative,
      generatedAt: now,
    },
  });

  if (agent && (written.tokensIn || written.tokensOut)) {
    await runtime.recordUsage(companyId, agent.id, {
      tokensIn: written.tokensIn,
      tokensOut: written.tokensOut,
      creditsUsed: creditsFromTokens(written.tokensIn, written.tokensOut),
      costCents: estimateCostCents(written.tokensIn, written.tokensOut),
    });
    await logAIUsage(companyId, 'ai_coowner_briefing');
  }

  return { created: true, date: clock.dateKey, narrative: written.narrative };
}

export async function runDailyBriefings(now = new Date()) {
  if (!isAiCoownerGloballyEnabled()) {
    return { skipped: true, companies: 0, created: 0 };
  }
  const settings = await getCoownerPlatformSettings();
  if (!settings.platformEnabled || !settings.briefingEnabled) {
    return { skipped: true, companies: 0, created: 0 };
  }
  const companies = await prisma.company.findMany({
    where: { aiCoownerEnabled: true },
    select: { id: true },
  });
  let created = 0;
  for (const company of companies) {
    try {
      const result = await generateDailyBriefing({ companyId: company.id, now });
      if (result.created) created += 1;
    } catch (error) {
      console.error('[AI Workforce] Briefing failed for company', company.id, error);
    }
  }
  return { skipped: false, companies: companies.length, created };
}
