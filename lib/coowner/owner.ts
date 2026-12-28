import prisma from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { creditsFromTokens, estimateCostCents, evaluateBudget, forecastMonthCredits, monthKey, startOfUtcMonth } from './budget';
import { parsePalette, normalizePermissionMode, CAPABILITY_CATALOG } from './capabilities';
import { getAgentForCompany, listAgents } from './conversations';
import { capabilitiesForPreset, getRoleTemplate, ALL_CAPABILITIES } from './roles';
import { clampCreditLimit, effectiveCreditLimit, getAiWorkforcePlanAllowance } from './plan-access';
import { getLiveMinuteSnapshot } from './live-minutes';
import { requireCompanyId, scopedIdWhere } from './scope';
import { avatarLookFor } from './avatar';
import { normalizeAgentLanguage } from './languages';
import { isMcpConnectorAgent } from './mcp-agent';
import type { CoownerPreset, PermissionMode } from './types';

export type OwnerAgentPatch = {
  name?: string;
  role?: string;
  tone?: string;
  status?: string;
  authorityPreset?: string;
  colorPalette?: string[];
  rolePrompt?: string;
  gender?: string;
  avatarType?: string;
  avatarRef?: string | null;
  avatarOptions?: Record<string, unknown> | null;
  readAloudDefault?: boolean;
  language?: string;
  monthlyCreditLimit?: number;
  monthlyBudgetCents?: number;
};

export async function getOwnerStatus(companyId: number) {
  const scoped = requireCompanyId(companyId);
  const [agents, pending, company] = await Promise.all([
    listAgents(scoped),
    prisma.coownerApproval.count({ where: { companyId: scoped, status: 'pending' } }),
    prisma.company.findUnique({ where: { id: scoped }, select: { planTier: true } }),
  ]);
  const workspaceAgents = agents.filter((agent) => !isMcpConnectorAgent(agent));
  const paused = workspaceAgents.length > 0 && workspaceAgents.every((agent) => agent.status === 'paused');
  const allowance = await getAiWorkforcePlanAllowance(company?.planTier);
  const liveMinutes = await getLiveMinuteSnapshot(scoped).catch(() => null);
  return {
    agents: workspaceAgents.map(serializeAgent),
    pendingApprovals: pending,
    presence: pending > 0 ? 'waiting' : paused ? 'paused' : 'idle',
    needsSetup: workspaceAgents.length === 0,
    maxAgents: allowance.maxAgents,
    planCredits: allowance.creditsPerAgent,
    planTier: company?.planTier || 'STARTUP',
    voiceEnabled: true,
    voiceProvider: 'groq-or-gemini',
    liveMinutes,
  };
}

export function serializeAgent(agent: {
  id: number;
  name: string;
  role: string;
  tone: string;
  status: string;
  authorityPreset: string;
  colorPalette: unknown;
  avatarUrl?: string | null;
  phoneStatus: string;
  monthlyCreditLimit: number;
  monthlyBudgetCents: number;
  rolePrompt?: string | null;
  voiceId?: string | null;
  voiceLanguage?: string | null;
  avatarType?: string | null;
  avatarRef?: string | null;
  avatarOptions?: unknown;
  readAloudDefault?: boolean | null;
}) {
  return {
    id: agent.id,
    name: agent.name,
    role: agent.role,
    roleLabel: getRoleTemplate(agent.role).label,
    tone: agent.tone,
    status: agent.status,
    authorityPreset: agent.authorityPreset,
    colorPalette: parsePalette(agent.colorPalette),
    avatarUrl: agent.avatarUrl || null,
    phoneStatus: agent.phoneStatus,
    monthlyCreditLimit: agent.monthlyCreditLimit,
    monthlyBudgetCents: agent.monthlyBudgetCents,
    rolePrompt: agent.rolePrompt || null,
    gender: agent.voiceId === 'male' ? 'male' : 'female',
    language: normalizeAgentLanguage(agent.voiceLanguage),
    avatarType: avatarLookFor({ avatarType: agent.avatarType, avatarUrl: agent.avatarUrl }),
    avatarRef: agent.avatarRef || null,
    avatarOptions: agent.avatarOptions || null,
    readAloudDefault: Boolean(agent.readAloudDefault),
    starterChips: getRoleTemplate(agent.role).starterChips,
    connector: isMcpConnectorAgent(agent),
  };
}

export async function updateAgent(companyId: number, agentId: number, patch: OwnerAgentPatch) {
  const existing = await getAgentForCompany(companyId, agentId);
  if (!existing || existing.status === 'archived') throw new Error('Agent not found in this company');
  const connector = isMcpConnectorAgent(existing);

  const nextPreset = (patch.authorityPreset || existing.authorityPreset) as CoownerPreset;
  const data: Record<string, unknown> = {};
  if (patch.name != null && !connector) data.name = String(patch.name).trim().slice(0, 40) || existing.name;
  if (patch.role && ['dispatcher', 'operations', 'insights', 'finance', 'customer_care', 'hr', 'custom'].includes(patch.role)) {
    data.role = patch.role;
  }
  if (patch.tone && ['professional', 'friendly', 'direct'].includes(patch.tone)) data.tone = patch.tone;
  if (patch.status && ['active', 'paused', 'archived'].includes(patch.status) && !(connector && patch.status === 'archived')) {
    data.status = patch.status;
  }
  if (patch.authorityPreset && ['cautious', 'balanced', 'trusted', 'custom'].includes(patch.authorityPreset)) {
    data.authorityPreset = patch.authorityPreset;
  }
  if (patch.colorPalette) data.colorPalette = parsePalette(patch.colorPalette);
  if (patch.rolePrompt !== undefined) data.rolePrompt = patch.rolePrompt;
  if (patch.gender) data.voiceId = String(patch.gender).toLowerCase() === 'male' ? 'male' : 'female';
  if (patch.language) data.voiceLanguage = normalizeAgentLanguage(patch.language);
  if (patch.avatarType && ['photo', 'orb', 'stork', '3d_builtin', '3d_custom', 'realistic'].includes(patch.avatarType)) {
    data.avatarType = patch.avatarType === 'photo' ? 'photo' : 'stork';
  }
  if (patch.avatarRef !== undefined) data.avatarRef = patch.avatarRef;
  if (patch.avatarOptions !== undefined) data.avatarOptions = patch.avatarOptions;
  if (patch.readAloudDefault !== undefined) data.readAloudDefault = Boolean(patch.readAloudDefault);
  if (patch.monthlyCreditLimit != null) {
    const company = await prisma.company.findUnique({
      where: { id: requireCompanyId(companyId) },
      select: { planTier: true },
    });
    const allowance = await getAiWorkforcePlanAllowance(company?.planTier);
    data.monthlyCreditLimit = clampCreditLimit(
      patch.monthlyCreditLimit,
      allowance.creditsPerAgent,
      existing.monthlyCreditLimit
    );
  }
  if (patch.monthlyBudgetCents != null) data.monthlyBudgetCents = Math.max(0, Math.floor(patch.monthlyBudgetCents));

  const agent = await prisma.coownerAgent.update({
    where: { id: existing.id },
    data,
  });

  const roleChanged = Boolean(data.role && data.role !== existing.role);
  if (
    (patch.authorityPreset && patch.authorityPreset !== 'custom' && patch.authorityPreset !== existing.authorityPreset) ||
    (roleChanged && nextPreset !== 'custom')
  ) {
    await applyPreset(companyId, agent.id, agent.role, nextPreset);
  }

  return serializeAgent(agent);
}

export async function applyPreset(companyId: number, agentId: number, role: string, preset: CoownerPreset | string) {
  const scoped = requireCompanyId(companyId);
  const caps = capabilitiesForPreset(role, preset);
  await Promise.all(
    ALL_CAPABILITIES.map((capability) =>
      prisma.coownerPermission.upsert({
        where: { agentId_capability: { agentId, capability } },
        create: { agentId, companyId: scoped, capability, mode: caps[capability] },
        update: { mode: caps[capability] },
      })
    )
  );
}

export async function listPermissions(companyId: number, agentId: number) {
  const agent = await getAgentForCompany(companyId, agentId);
  if (!agent) throw new Error('Agent not found in this company');
  const { ensureMissingCapabilities } = await import('./permissions');
  await ensureMissingCapabilities(companyId, agent.id);
  const rows = await prisma.coownerPermission.findMany({
    where: { companyId: requireCompanyId(companyId), agentId: agent.id },
  });
  const byKey = new Map(rows.map((row) => [row.capability, row]));
  return CAPABILITY_CATALOG.map((meta) => {
    const row = byKey.get(meta.key);
    return {
      ...meta,
      mode: (row?.mode || 'off') as PermissionMode,
      limits: (row?.limits as Record<string, unknown> | null) || null,
    };
  });
}

export async function updatePermissions(
  companyId: number,
  agentId: number,
  items: Array<{ capability: string; mode?: string; limits?: Record<string, unknown> | null }>
) {
  const agent = await getAgentForCompany(companyId, agentId);
  if (!agent) throw new Error('Agent not found in this company');
  const scoped = requireCompanyId(companyId);
  for (const item of items) {
    if (!ALL_CAPABILITIES.includes(item.capability as (typeof ALL_CAPABILITIES)[number])) continue;
    const mode = normalizePermissionMode(item.capability, item.mode);
    await prisma.coownerPermission.upsert({
      where: { agentId_capability: { agentId: agent.id, capability: item.capability } },
      create: {
        agentId: agent.id,
        companyId: scoped,
        capability: item.capability,
        mode,
        limits: (item.limits ?? undefined) as Prisma.InputJsonValue | undefined,
      },
      update: {
        mode,
        ...(item.limits !== undefined ? { limits: item.limits as Prisma.InputJsonValue } : {}),
      },
    });
  }
  await prisma.coownerAgent.update({
    where: { id: agent.id },
    data: { authorityPreset: 'custom' },
  });
  return listPermissions(scoped, agent.id);
}

export async function applyGuardrailLimits(
  companyId: number,
  agentId: number,
  limits: {
    contactCleaners?: boolean;
    contactClients?: boolean;
    contactManagers?: boolean;
    dailyActionCap?: number;
    maxInvoiceAmount?: number;
  }
) {
  const payload = {
    contactCleaners: limits.contactCleaners !== false,
    contactClients: limits.contactClients === true,
    contactManagers: limits.contactManagers !== false,
    dailyActionCap: limits.dailyActionCap && limits.dailyActionCap > 0 ? limits.dailyActionCap : undefined,
    maxInvoiceAmount: limits.maxInvoiceAmount && limits.maxInvoiceAmount > 0 ? limits.maxInvoiceAmount : undefined,
  };
  const scoped = requireCompanyId(companyId);
  const rows = await prisma.coownerPermission.findMany({
    where: { companyId: scoped, agentId },
  });
  await Promise.all(
    rows.map((row) =>
      prisma.coownerPermission.update({
        where: { id: row.id },
        data: { limits: { ...((row.limits as object) || {}), ...payload } as Prisma.InputJsonValue },
      })
    )
  );
}

export async function deleteAgent(companyId: number, agentId: number) {
  const existing = await getAgentForCompany(companyId, agentId);
  if (!existing) throw new Error('Agent not found in this company');
  if (isMcpConnectorAgent(existing)) throw new Error('Claude and ChatGPT access stays on the Team tab');
  await prisma.coownerAgent.delete({ where: { id: existing.id } });
  return { id: existing.id, name: existing.name };
}

export async function reservePhoneLine(companyId: number, agentId: number, reserved: boolean) {
  const agent = await getAgentForCompany(companyId, agentId);
  if (!agent) throw new Error('Agent not found in this company');
  const updated = await prisma.coownerAgent.update({
    where: { id: agent.id },
    data: { phoneStatus: reserved ? 'reserved' : 'none' },
  });
  return serializeAgent(updated);
}

export async function listPendingApprovals(companyId: number, agentId?: number) {
  return prisma.coownerApproval.findMany({
    where: {
      companyId: requireCompanyId(companyId),
      status: 'pending',
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      ...(agentId ? { agentId } : {}),
    },
    include: {
      action: true,
      agent: { select: { id: true, name: true, colorPalette: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 40,
  });
}

export async function listActivity(input: {
  companyId: number;
  agentId?: number;
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  take?: number;
}) {
  const scoped = requireCompanyId(input.companyId);
  const rows = await prisma.coownerAction.findMany({
    where: {
      companyId: scoped,
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.from || input.to
        ? {
            createdAt: {
              ...(input.from ? { gte: new Date(input.from) } : {}),
              ...(input.to ? { lte: new Date(input.to) } : {}),
            },
          }
        : {}),
      ...(input.q
        ? {
            OR: [
              { toolName: { contains: input.q, mode: 'insensitive' } },
              { resultSummary: { contains: input.q, mode: 'insensitive' } },
              { reason: { contains: input.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: {
      agent: { select: { id: true, name: true } },
      approval: { select: { status: true, decidedBy: true, decidedAt: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(2000, Math.max(1, input.take || (input.from || input.to ? 1000 : 200))),
  });
  return rows;
}

export async function undoAction(companyId: number, actionId: number) {
  const scoped = requireCompanyId(companyId);
  const action = await prisma.coownerAction.findFirst({
    where: scopedIdWhere(scoped, actionId),
  });
  if (!action) throw new Error('Action not found in this company');
  if (!action.reversible || action.status !== 'executed') {
    throw new Error('This action cannot be undone');
  }
  const payload = (action.undoPayload || {}) as Record<string, unknown>;
  if (action.toolName === 'assign_cleaner') {
    const taskId = Number(payload.taskId);
    const previousCleanerId = payload.previousCleanerId == null ? null : Number(payload.previousCleanerId);
    const task = await prisma.task.findFirst({ where: scopedIdWhere(scoped, taskId) });
    if (!task) throw new Error('Job not found in this company');
    const { reconcileTaskAssignments, notifyRetainedTaskAssignments } = await import('@/lib/task-assignments');
    const reconciled = await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: task.id },
        data: {
          assignedUserId: previousCleanerId,
          status: previousCleanerId ? task.status : task.status === 'ASSIGNED' ? 'PLANNED' : task.status,
        },
      });
      return reconcileTaskAssignments({
        taskId: task.id,
        companyId: scoped,
        cleanerIds: previousCleanerId ? [previousCleanerId] : [],
        reason: 'coowner_undo_assign',
        tx,
      });
    }, { timeout: 20000 });
    if (reconciled.retainedUserIds.length) {
      await notifyRetainedTaskAssignments({
        companyId: scoped,
        taskId: task.id,
        retainedUserIds: reconciled.retainedUserIds,
        reason: 'coowner_undo_assign',
      });
    }
  } else if (action.toolName === 'update_supply') {
    const supplyId = Number(payload.supplyId);
    const item = await prisma.supplyItem.findFirst({ where: { id: supplyId, companyId: scoped } });
    if (!item) throw new Error('Supply not found in this company');
    await prisma.supplyItem.update({
      where: { id: item.id },
      data: {
        currentStock: Number(payload.previousStock ?? item.currentStock),
        minStock: Number(payload.previousMinStock ?? item.minStock),
        name: String(payload.previousName || item.name),
      },
    });
  } else if (action.toolName === 'update_job') {
    const taskId = Number(payload.taskId);
    const task = await prisma.task.findFirst({ where: scopedIdWhere(scoped, taskId) });
    if (!task) throw new Error('Job not found in this company');
    await prisma.task.update({
      where: { id: task.id },
      data: {
        title: String(payload.title || task.title),
        description: payload.description == null ? task.description : String(payload.description),
        status: (payload.status || task.status) as typeof task.status,
        scheduledDate: payload.scheduledDate ? new Date(String(payload.scheduledDate)) : null,
      },
    });
  } else if (action.toolName === 'create_task') {
    const taskId = Number(payload.taskId);
    const task = await prisma.task.findFirst({ where: scopedIdWhere(scoped, taskId) });
    if (!task) throw new Error('Job not found in this company');
    if (!['DRAFT', 'PLANNED', 'ASSIGNED'].includes(String(task.status))) {
      throw new Error('This job has already started and cannot be undone');
    }
    await prisma.task.update({
      where: { id: task.id },
      data: { status: 'ARCHIVED' },
    });
  } else if (action.toolName === 'update_property') {
    const propertyId = Number(payload.propertyId);
    const property = await prisma.property.findFirst({ where: scopedIdWhere(scoped, propertyId) });
    if (!property) throw new Error('Property not found in this company');
    await prisma.property.update({
      where: { id: property.id },
      data: {
        address: String(payload.address || property.address),
        postcode: payload.postcode == null ? null : String(payload.postcode),
        notes: payload.notes == null ? null : String(payload.notes),
        clientName: payload.clientName == null ? null : String(payload.clientName),
        clientEmail: payload.clientEmail == null ? null : String(payload.clientEmail),
        clientPhone: payload.clientPhone == null ? null : String(payload.clientPhone),
      },
    });
  } else {
    throw new Error('Undo is not available for this action yet');
  }

  return prisma.coownerAction.update({
    where: { id: action.id },
    data: { status: 'undone' },
  });
}

export async function getUsage(companyId: number, agentId?: number) {
  const scoped = requireCompanyId(companyId);
  const monthStart = startOfUtcMonth();
  const agents = agentId
    ? [await getAgentForCompany(scoped, agentId)].filter(Boolean)
    : (await listAgents(scoped)).filter((agent) => !isMcpConnectorAgent(agent));
  const company = await prisma.company.findUnique({
    where: { id: scoped },
    select: { planTier: true },
  });
  const allowance = await getAiWorkforcePlanAllowance(company?.planTier);
  const rows = [];
  for (const agent of agents) {
    if (!agent) continue;
    const usage = await prisma.coownerUsageDaily.aggregate({
      where: { companyId: scoped, agentId: agent.id, date: { gte: monthStart } },
      _sum: { creditsUsed: true, estimatedCostCents: true, tokensIn: true, tokensOut: true, callCount: true },
    });
    const daily = await prisma.coownerUsageDaily.findMany({
      where: { companyId: scoped, agentId: agent.id, date: { gte: monthStart } },
      orderBy: { date: 'asc' },
    });
    const tokensIn = usage._sum.tokensIn || 0;
    const tokensOut = usage._sum.tokensOut || 0;
    const snapshot = evaluateBudget({
      creditsUsed: creditsFromTokens(tokensIn, tokensOut),
      creditLimit: effectiveCreditLimit(agent.monthlyCreditLimit, allowance.creditsPerAgent),
      costCentsUsed: estimateCostCents(tokensIn, tokensOut),
      budgetCents: agent.monthlyBudgetCents,
    });
    const daysInMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 0)).getUTCDate();
    const activeDays = daily.filter((row) => (row.tokensIn || 0) + (row.tokensOut || 0) > 0).length;
    const forecastCredits = forecastMonthCredits(snapshot.creditsUsed, activeDays, daysInMonth);
    rows.push({
      agent: serializeAgent(agent),
      month: monthKey(),
      snapshot,
      forecastCredits,
      tokensIn: usage._sum.tokensIn || 0,
      tokensOut: usage._sum.tokensOut || 0,
      callCount: usage._sum.callCount || 0,
      daily: daily.map((row) => ({
        date: row.date.toISOString().slice(0, 10),
        creditsUsed: creditsFromTokens(row.tokensIn, row.tokensOut),
        tokensIn: row.tokensIn,
        tokensOut: row.tokensOut,
        callCount: row.callCount,
      })),
    });
  }
  return rows;
}

export async function agentTodayStats(companyId: number, agentId: number) {
  const scoped = requireCompanyId(companyId);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const [actionsToday, awaiting, usage] = await Promise.all([
    prisma.coownerAction.count({
      where: { companyId: scoped, agentId, createdAt: { gte: start }, status: { in: ['executed', 'approved'] } },
    }),
    prisma.coownerApproval.count({ where: { companyId: scoped, agentId, status: 'pending' } }),
    getUsage(scoped, agentId),
  ]);
  return {
    actionsToday,
    awaiting,
    budgetPercent: Math.round(usage[0]?.snapshot.percent || 0),
  };
}
