import prisma from '@/lib/prisma';
import { executeTool } from './execute-tool';
import { createPrismaRuntime } from './prisma-runtime';
import { requireCompanyId } from './scope';
import type { CoownerActor } from './types';

const ROLE_FOR_KIND: Record<string, string> = {
  unassigned_soon: 'dispatcher',
  overdue_job: 'operations',
  late_clock_in: 'hr',
  missing_photos: 'customer_care',
  followup_photos: 'customer_care',
  new_complaint: 'customer_care',
  pending_booking: 'customer_care',
  low_supply: 'operations',
  overdue_invoice: 'finance',
  staffing_gap: 'hr',
  insight_pressure: 'insights',
};

export function roleForAlertKind(kind: string): string | null {
  return ROLE_FOR_KIND[kind] || null;
}

export function pickRoleAgent<T extends { id: number; role: string; status: string }>(
  agents: T[],
  role: string | null
): T | null {
  const active = agents.filter((agent) => agent.status === 'active');
  if (!active.length) return null;
  if (role) {
    const match = active.find((agent) => agent.role === role);
    if (match) return match;
  }
  return active.find((agent) => agent.role === 'operations') || active[0];
}

export function actionAlreadyOpen(input: {
  pending: Array<{ toolName: string; args: unknown }>;
  recent: Array<{ toolName: string; args: unknown; status: string; createdAt: Date }>;
  toolName: string;
  entityId?: number | null;
  now?: Date;
}): boolean {
  const sameEntity = (args: unknown) => {
    if (!input.entityId || !args || typeof args !== 'object') return false;
    const row = args as Record<string, unknown>;
    return [row.taskId, row.invoiceId, row.supplyId, row.bookingId, row.clientId].some(
      (value) => Number(value) === input.entityId
    );
  };
  if (input.pending.some((row) => row.toolName === input.toolName && sameEntity(row.args))) return true;
  const since = (input.now || new Date()).getTime() - 12 * 60 * 60 * 1000;
  return input.recent.some(
    (row) =>
      row.toolName === input.toolName &&
      sameEntity(row.args) &&
      ['executed', 'awaiting_approval', 'approved'].includes(row.status) &&
      row.createdAt.getTime() >= since
  );
}

async function loadOpenWork(companyId: number) {
  const [pending, recent] = await Promise.all([
    prisma.coownerAction.findMany({
      where: { companyId, status: 'awaiting_approval' },
      select: { toolName: true, args: true },
      take: 80,
    }),
    prisma.coownerAction.findMany({
      where: { companyId, createdAt: { gte: new Date(Date.now() - 12 * 60 * 60 * 1000) } },
      select: { toolName: true, args: true, status: true, createdAt: true },
      take: 120,
    }),
  ]);
  return { pending, recent };
}

export async function requestPermittedAction(input: {
  companyId: number;
  agentId: number;
  actor: CoownerActor;
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  permissionMode: string | null;
  quiet: boolean;
  entityId?: number | null;
}): Promise<{ status: 'executed' | 'waiting' | 'skipped' | 'failed' | 'denied'; actionId?: number; approvalId?: number }> {
  if (input.permissionMode !== 'auto' && input.permissionMode !== 'ask') return { status: 'skipped' };
  if (input.quiet && input.toolName.includes('message')) return { status: 'skipped' };

  const open = await loadOpenWork(input.companyId);
  if (
    actionAlreadyOpen({
      pending: open.pending,
      recent: open.recent,
      toolName: input.toolName,
      entityId: input.entityId,
    })
  ) {
    return { status: 'skipped' };
  }

  const result = await executeTool({
    runtime: createPrismaRuntime(),
    actor: input.actor,
    agentId: input.agentId,
    toolName: input.toolName,
    args: input.args,
    reason: input.reason,
  });
  if (result.status === 'executed') return { status: 'executed', actionId: result.actionId };
  if (result.status === 'awaiting_approval') {
    return { status: 'waiting', actionId: result.actionId, approvalId: result.approvalId };
  }
  if (result.status === 'denied') return { status: 'denied', actionId: result.actionId };
  if (result.status === 'failed' || result.status === 'executing') return { status: 'failed', actionId: result.actionId };
  return { status: 'skipped', actionId: result.actionId };
}

export async function scanRoleWatch(input: {
  companyId: number;
  agents: Array<{ id: number; role: string; status: string; permissions: Array<{ capability: string; mode: string }> }>;
  dateKey: string;
  now: Date;
}): Promise<
  Array<{
    kind: string;
    severity: 'low' | 'medium' | 'high';
    title: string;
    body: string;
    entityType: string;
    entityId: number;
    dedupeKey: string;
    capability?: string;
  }>
> {
  const companyId = requireCompanyId(input.companyId);
  const drafts: Array<{
    kind: string;
    severity: 'low' | 'medium' | 'high';
    title: string;
    body: string;
    entityType: string;
    entityId: number;
    dedupeKey: string;
    capability?: string;
  }> = [];

  const finance = pickRoleAgent(input.agents, 'finance');
  if (finance && finance.permissions.find((row) => row.capability === 'reports.read')?.mode !== 'off') {
    const overdue = await prisma.clientInvoice.findMany({
      where: {
        companyId,
        status: { in: ['sent', 'overdue'] },
        dueDate: { lt: input.now },
      },
      select: { id: true, invoiceNumber: true, clientName: true, totalAmount: true, dueDate: true },
      take: 20,
    });
    for (const invoice of overdue) {
      drafts.push({
        kind: 'overdue_invoice',
        severity: 'high',
        title: `Invoice ${invoice.invoiceNumber} is overdue`,
        body: `${invoice.clientName} still owes ${invoice.totalAmount.toString()} on invoice ${invoice.invoiceNumber}.`,
        entityType: 'invoice',
        entityId: invoice.id,
        dedupeKey: `overdue_invoice:invoice:${invoice.id}:${input.dateKey}`,
        capability: 'reports.read',
      });
    }
  }

  const hr = pickRoleAgent(input.agents, 'hr');
  if (hr && hr.permissions.find((row) => row.capability === 'cleaners.read')?.mode !== 'off') {
    const dayStart = new Date(`${input.dateKey}T00:00:00.000Z`);
    const dayEnd = new Date(`${input.dateKey}T23:59:59.999Z`);
    const [jobs, cleaners] = await Promise.all([
      prisma.task.count({
        where: { companyId, scheduledDate: { gte: dayStart, lte: dayEnd }, status: { notIn: ['DRAFT', 'ARCHIVED'] } },
      }),
      prisma.user.count({ where: { companyId, isActive: true, role: 'CLEANER' } }),
    ]);
    if (jobs > 0 && cleaners > 0 && jobs > cleaners * 3) {
      drafts.push({
        kind: 'staffing_gap',
        severity: 'medium',
        title: 'Today looks short-staffed',
        body: `${jobs} jobs are scheduled today and ${cleaners} cleaners are active.`,
        entityType: 'company',
        entityId: companyId,
        dedupeKey: `staffing_gap:company:${companyId}:${input.dateKey}`,
        capability: 'cleaners.read',
      });
    }
  }

  const insights = pickRoleAgent(input.agents, 'insights');
  if (insights && insights.permissions.find((row) => row.capability === 'reports.read')?.mode !== 'off') {
    const openHigh = await prisma.coownerAttentionItem.count({
      where: { companyId, status: 'open', severity: 'high' },
    });
    if (openHigh >= 3) {
      drafts.push({
        kind: 'insight_pressure',
        severity: 'medium',
        title: 'Several high-priority items are still open',
        body: `${openHigh} high-priority attention items are open across the company.`,
        entityType: 'company',
        entityId: companyId,
        dedupeKey: `insight_pressure:company:${companyId}:${input.dateKey}`,
        capability: 'reports.read',
      });
    }
  }

  return drafts;
}
