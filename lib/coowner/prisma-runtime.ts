import { UserRole } from '@prisma/client';
import prisma from '@/lib/prisma';
import { recommendCleanersForTask } from '@/lib/ai/assignment-recommendations';
import { getCompanyCleanerLocations } from '@/lib/cleaner-tracking';
import { createNotification, sendTaskAssignmentNotifications } from '@/lib/notifications';
import { agentAssignmentBlock, validateAssignment } from '@/lib/rota-conflicts';
import { getCompanySupplyForecast } from '@/lib/supply-forecast';
import { checkPlanLimit } from '@/lib/subscription';
import { companyHasAiWorkforcePlan, effectiveCreditLimit } from './plan-access';
import { sendTaskThreadMessage } from '@/lib/task-chat';
import { creditsFromTokens, estimateCostCents, evaluateBudget, startOfUtcMonth } from './budget';
import { getCoownerPlatformSettings } from './platform-settings';
import { requireCompanyId, scopedCompanyWhere, scopedIdWhere } from './scope';
import { resolveTaskStatusFilter, resolveTaskStatusWrite, TASK_STATUSES } from './task-status';
import { ensureMissingCapabilities } from './permissions';
import type {
  CoownerRuntime,
  DomainBooking,
  DomainClient,
  DomainNote,
  DomainSearchHit,
  DomainSupply,
  DomainTask,
} from './runtime';
import type { CoownerActionRecord, CoownerApprovalRecord } from './runtime-types';
import type { CoownerAgentRecord, CoownerEvent, CoownerPermissionRecord } from './types';

function asTask(row: {
  id: number;
  companyId: number;
  propertyId: number;
  title: string;
  description: string | null;
  status: string;
  scheduledDate: Date | null;
  assignedUserId: number | null;
  estimatedDurationMinutes: number | null;
}): DomainTask {
  return row;
}

function asClient(row: {
  id: number;
  companyId: number;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  isActive: boolean;
}): DomainClient {
  return row;
}

function asBooking(row: {
  id: number;
  companyId: number;
  clientId: number | null;
  propertyId: number | null;
  taskId: number | null;
  guestName: string;
  guestEmail: string | null;
  guestPhone: string | null;
  address: string | null;
  serviceType: string | null;
  notes: string | null;
  requestedStart: Date;
  requestedEnd: Date | null;
  status: string;
  source: string;
}): DomainBooking {
  return row;
}

function asSupply(row: {
  id: number;
  companyId: number;
  name: string;
  unit: string;
  currentStock: number;
  minStock: number;
  isActive: boolean;
}): DomainSupply {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    unit: row.unit,
    currentStock: row.currentStock,
    minStock: row.minStock,
    isActive: row.isActive,
  };
}

function jsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export function createPrismaRuntime(): CoownerRuntime {
  return {
    async getPlatformEnabled() {
      const settings = await getCoownerPlatformSettings();
      return settings.platformEnabled === true;
    },

    async getCompanyFlag(companyId) {
      const company = await prisma.company.findUnique({
        where: { id: requireCompanyId(companyId) },
        select: { aiCoownerEnabled: true },
      });
      return company?.aiCoownerEnabled === true;
    },

    async getCompanyPlan(companyId) {
      const company = await prisma.company.findUnique({
        where: { id: requireCompanyId(companyId) },
        select: { planTier: true },
      });
      return company?.planTier || null;
    },

    async getAgent(companyId, agentId) {
      const agent = await prisma.coownerAgent.findFirst({
        where: scopedIdWhere(companyId, agentId),
      });
      if (!agent) return null;
      return {
        id: agent.id,
        companyId: agent.companyId,
        name: agent.name,
        role: agent.role,
        status: agent.status,
        monthlyBudgetCents: agent.monthlyBudgetCents,
        monthlyCreditLimit: agent.monthlyCreditLimit,
        authorityPreset: agent.authorityPreset,
      } satisfies CoownerAgentRecord;
    },

    async getPermissions(companyId, agentId) {
      await ensureMissingCapabilities(companyId, agentId);
      const rows = await prisma.coownerPermission.findMany({
        where: { ...scopedCompanyWhere(companyId), agentId },
      });
      return rows.map(
        (row) =>
          ({
            capability: row.capability,
            mode: row.mode,
            limits: (row.limits as Record<string, unknown> | null) || null,
          }) satisfies CoownerPermissionRecord
      );
    },

    async getBudget(companyId, agent) {
      const scoped = requireCompanyId(companyId);
      const monthStart = startOfUtcMonth();
      const usage = await prisma.coownerUsageDaily.aggregate({
        where: { agentId: agent.id, companyId: scoped, date: { gte: monthStart } },
        _sum: { creditsUsed: true, estimatedCostCents: true, tokensIn: true, tokensOut: true },
      });
      const [plan, allowance] = await Promise.all([
        checkPlanLimit(scoped, 'ai_request'),
        companyHasAiWorkforcePlan(scoped),
      ]);
      const tokensIn = usage._sum.tokensIn || 0;
      const tokensOut = usage._sum.tokensOut || 0;
      return evaluateBudget({
        creditsUsed: creditsFromTokens(tokensIn, tokensOut),
        creditLimit: effectiveCreditLimit(agent.monthlyCreditLimit, allowance.creditsPerAgent),
        costCentsUsed: estimateCostCents(tokensIn, tokensOut),
        budgetCents: agent.monthlyBudgetCents,
        platformAiRequestsAllowed: plan.allowed,
      });
    },

    async recordUsage(companyId, agentId, usage) {
      const scoped = requireCompanyId(companyId);
      const date = new Date(new Date().toISOString().slice(0, 10));
      await prisma.coownerUsageDaily.upsert({
        where: { agentId_date: { agentId, date } },
        create: {
          agentId,
          companyId: scoped,
          date,
          tokensIn: usage.tokensIn,
          tokensOut: usage.tokensOut,
          creditsUsed: usage.creditsUsed,
          estimatedCostCents: usage.costCents,
          callCount: 1,
        },
        update: {
          tokensIn: { increment: usage.tokensIn },
          tokensOut: { increment: usage.tokensOut },
          creditsUsed: { increment: usage.creditsUsed },
          estimatedCostCents: { increment: usage.costCents },
          callCount: { increment: 1 },
        },
      });
    },

    async createAction(input) {
      try {
        const row = await prisma.coownerAction.create({
          data: {
            agentId: input.agentId,
            companyId: requireCompanyId(input.companyId),
            conversationId: input.conversationId ?? null,
            toolName: input.toolName,
            args: input.args as object,
            resultSummary: input.resultSummary ?? null,
            reason: input.reason ?? null,
            dataUsed: (input.dataUsed as object) ?? undefined,
            status: input.status,
            riskTier: input.riskTier,
            approvedBy: input.approvedBy ?? null,
            reversible: input.reversible,
            undoPayload: (input.undoPayload as object) ?? undefined,
            idempotencyKey: input.idempotencyKey ?? null,
            tokens: input.tokens,
            costCents: input.costCents,
          },
        });
        return mapAction(row);
      } catch (error) {
        if (input.idempotencyKey && error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'P2002') {
          const existing = await prisma.coownerAction.findFirst({
            where: { companyId: requireCompanyId(input.companyId), idempotencyKey: input.idempotencyKey },
          });
          if (existing) return mapAction(existing);
        }
        throw error;
      }
    },

    async updateAction(companyId, actionId, patch) {
      const existing = await prisma.coownerAction.findFirst({
        where: scopedIdWhere(companyId, actionId),
      });
      if (!existing) throw new Error('Action not found');
      const row = await prisma.coownerAction.update({
        where: { id: existing.id },
        data: {
          resultSummary: patch.resultSummary ?? existing.resultSummary,
          status: patch.status ?? existing.status,
          approvedBy: patch.approvedBy === undefined ? existing.approvedBy : patch.approvedBy,
          undoPayload:
            patch.undoPayload === undefined
              ? (existing.undoPayload as object | undefined)
              : ((patch.undoPayload as object) ?? undefined),
          idempotencyKey: patch.idempotencyKey === undefined ? existing.idempotencyKey : patch.idempotencyKey,
          dataUsed:
            patch.dataUsed === undefined
              ? (existing.dataUsed as object | undefined)
              : ((patch.dataUsed as object) ?? undefined),
          args: (patch.args as object) ?? (existing.args as object),
        },
      });
      return mapAction(row);
    },

    async getAction(companyId, actionId) {
      const row = await prisma.coownerAction.findFirst({
        where: scopedIdWhere(companyId, actionId),
      });
      return row ? mapAction(row) : null;
    },

    async findActionByIdempotencyKey(companyId, key) {
      const row = await prisma.coownerAction.findFirst({
        where: { companyId: requireCompanyId(companyId), idempotencyKey: key },
        orderBy: { id: 'desc' },
      });
      return row ? mapAction(row) : null;
    },

    async createApproval(input) {
      const companyId = requireCompanyId(input.companyId);
      const existing = await prisma.coownerApproval.findFirst({
        where: { companyId, actionId: input.actionId },
      });
      if (existing) return mapApproval(existing);
      const row = await prisma.coownerApproval.create({
        data: {
          actionId: input.actionId,
          agentId: input.agentId,
          companyId,
          status: input.status,
          requestedArgs: input.requestedArgs as object,
          editedArgs: (input.editedArgs as object) ?? undefined,
          decidedBy: input.decidedBy ?? null,
          decidedAt: input.decidedAt ?? null,
          expiresAt: input.expiresAt ?? null,
        },
      });
      return mapApproval(row);
    },

    async getApproval(companyId, approvalId) {
      const row = await prisma.coownerApproval.findFirst({
        where: scopedIdWhere(companyId, approvalId),
      });
      return row ? mapApproval(row) : null;
    },

    async getApprovalForAction(companyId, actionId) {
      const row = await prisma.coownerApproval.findFirst({
        where: { companyId: requireCompanyId(companyId), actionId },
      });
      return row ? mapApproval(row) : null;
    },

    async updateApproval(companyId, approvalId, patch) {
      const existing = await prisma.coownerApproval.findFirst({
        where: scopedIdWhere(companyId, approvalId),
      });
      if (!existing) throw new Error('Approval not found');
      const row = await prisma.coownerApproval.update({
        where: { id: existing.id },
        data: {
          status: patch.status ?? existing.status,
          editedArgs:
            patch.editedArgs === undefined
              ? (existing.editedArgs as object | undefined)
              : ((patch.editedArgs as object) ?? undefined),
          decidedBy: patch.decidedBy === undefined ? existing.decidedBy : patch.decidedBy,
          decidedAt: patch.decidedAt === undefined ? existing.decidedAt : patch.decidedAt,
          expiresAt: patch.expiresAt === undefined ? existing.expiresAt : patch.expiresAt,
        },
      });
      return mapApproval(row);
    },

    async getBriefing(companyId, date) {
      const row = await prisma.coownerBriefing.findFirst({
        where: { companyId: requireCompanyId(companyId), date: new Date(date) },
      });
      if (!row) return null;
      return { summary: row.summary, narrative: row.narrative };
    },

    async emit(_event: CoownerEvent) {
      // Chat streaming is handled by runAgentTurn SSE events. Audit rows are persisted above.
    },

    domain: {
      async listTasks(companyId, filters) {
        const statusFilter = resolveTaskStatusFilter(filters?.status);
        const rows = await prisma.task.findMany({
          where: {
            ...scopedCompanyWhere(companyId),
            ...(statusFilter.kind === 'one' ? { status: statusFilter.status } : {}),
            ...(statusFilter.kind === 'in' ? { status: { in: statusFilter.statuses } } : {}),
            ...(filters?.cleanerId
              ? {
                  OR: [
                    { assignedUserId: filters.cleanerId },
                    { taskAssignments: { some: { userId: filters.cleanerId } } },
                  ],
                }
              : {}),
            ...(filters?.from || filters?.to
              ? {
                  scheduledDate: {
                    ...(filters.from ? { gte: filters.from } : {}),
                    ...(filters.to ? { lte: filters.to } : {}),
                  },
                }
              : {}),
          },
          orderBy: { scheduledDate: 'asc' },
          take: 100,
        });
        return rows.map(asTask);
      },

      async getTask(companyId, taskId) {
        const row = await prisma.task.findFirst({
          where: scopedIdWhere(companyId, taskId),
        });
        return row ? asTask(row) : null;
      },

      async listCleaners(companyId) {
        return prisma.user.findMany({
          where: { ...scopedCompanyWhere(companyId), role: 'CLEANER' },
          select: {
            id: true,
            companyId: true,
            firstName: true,
            lastName: true,
            email: true,
            isActive: true,
          },
        }).then((rows) =>
          rows.map((row) => ({
            ...row,
            companyId: row.companyId || requireCompanyId(companyId),
          }))
        );
      },

      async getCleaner(companyId, cleanerId) {
        const row = await prisma.user.findFirst({
          where: { ...scopedIdWhere(companyId, cleanerId), role: 'CLEANER' },
          select: {
            id: true,
            companyId: true,
            firstName: true,
            lastName: true,
            email: true,
            isActive: true,
          },
        });
        if (!row) return null;
        return { ...row, companyId: row.companyId || requireCompanyId(companyId) };
      },

      async getProperty(companyId, propertyId) {
        return prisma.property.findFirst({
          where: scopedIdWhere(companyId, propertyId),
          select: { id: true, companyId: true, address: true, postcode: true, notes: true, clientName: true, clientEmail: true, clientPhone: true },
        });
      },

      async updateProperty(companyId, propertyId, patch) {
        const existing = await prisma.property.findFirst({
          where: scopedIdWhere(companyId, propertyId),
          select: { id: true },
        });
        if (!existing) throw new Error('Property not found in this company');
        return prisma.property.update({
          where: { id: existing.id },
          data: {
            ...(patch.address != null ? { address: String(patch.address).trim().slice(0, 240) } : {}),
            ...(patch.postcode !== undefined ? { postcode: patch.postcode } : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
            ...(patch.clientName !== undefined ? { clientName: patch.clientName } : {}),
            ...(patch.clientEmail !== undefined ? { clientEmail: patch.clientEmail } : {}),
            ...(patch.clientPhone !== undefined ? { clientPhone: patch.clientPhone } : {}),
          },
          select: { id: true, companyId: true, address: true, postcode: true, notes: true, clientName: true, clientEmail: true, clientPhone: true },
        });
      },

      async listNotesForTask(companyId, taskId) {
        const task = await prisma.task.findFirst({
          where: scopedIdWhere(companyId, taskId),
          select: { id: true },
        });
        if (!task) return [];
        return prisma.note.findMany({
          where: { taskId: task.id },
          select: {
            id: true,
            taskId: true,
            propertyId: true,
            content: true,
            noteType: true,
            status: true,
          },
        });
      },

      async listPhotosForTask(companyId, taskId) {
        const task = await prisma.task.findFirst({
          where: scopedIdWhere(companyId, taskId),
          select: { id: true },
        });
        if (!task) return [];
        return prisma.photo.findMany({
          where: { taskId: task.id, task: { companyId: requireCompanyId(companyId) } },
          select: { id: true, taskId: true, photoType: true },
        });
      },

      async listOpenIssues(companyId) {
        const scoped = requireCompanyId(companyId);
        return prisma.note.findMany({
          where: {
            noteType: 'issue',
            status: { in: ['OPEN', 'IN_PROGRESS'] },
            OR: [{ task: { companyId: scoped } }, { property: { companyId: scoped } }],
          },
          select: {
            id: true,
            taskId: true,
            propertyId: true,
            content: true,
            noteType: true,
            status: true,
          },
          take: 50,
        });
      },

      async listInvoices(companyId) {
        const rows = await prisma.clientInvoice.findMany({
          where: scopedCompanyWhere(companyId),
          select: { id: true, companyId: true, status: true, totalAmount: true, taskId: true },
          take: 200,
        });
        return rows.map((row) => ({
          id: row.id,
          companyId: row.companyId,
          status: row.status,
          totalAmount: Number(row.totalAmount),
          taskId: row.taskId,
        }));
      },

      async findInvoiceForTask(companyId, taskId) {
        const scoped = requireCompanyId(companyId);
        const row = await prisma.clientInvoice.findFirst({
          where: {
            companyId: scoped,
            status: { not: 'void' },
            OR: [{ taskId }, { invoiceTasks: { some: { taskId } } }],
          },
          select: { id: true, companyId: true, status: true, totalAmount: true, taskId: true },
        });
        if (!row) return null;
        return {
          id: row.id,
          companyId: row.companyId,
          status: row.status,
          totalAmount: Number(row.totalAmount),
          taskId: row.taskId,
        };
      },

      async createInvoiceDraft(companyId, input) {
        const { createCompanyInvoiceDraft } = await import('@/lib/mcp/invoice-ops');
        return createCompanyInvoiceDraft(companyId, input);
      },

      async sendInvoice(companyId, invoiceId) {
        const { sendCompanyInvoice } = await import('@/lib/mcp/invoice-ops');
        return sendCompanyInvoice(companyId, invoiceId);
      },

      async listClients(companyId, query) {
        const scoped = requireCompanyId(companyId);
        const q = String(query || '').trim();
        const rows = await prisma.client.findMany({
          where: {
            companyId: scoped,
            ...(q
              ? {
                  OR: [
                    { name: { contains: q, mode: 'insensitive' } },
                    { email: { contains: q, mode: 'insensitive' } },
                    { phone: { contains: q, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          orderBy: { name: 'asc' },
          take: 40,
        });
        return rows.map(asClient);
      },

      async getClient(companyId, clientId) {
        const row = await prisma.client.findFirst({
          where: scopedIdWhere(companyId, clientId),
        });
        return row ? asClient(row) : null;
      },

      async listBookings(companyId, filters) {
        const rows = await prisma.bookingRequest.findMany({
          where: {
            ...scopedCompanyWhere(companyId),
            ...(filters?.status ? { status: filters.status } : {}),
            ...(filters?.from || filters?.to
              ? {
                  requestedStart: {
                    ...(filters.from ? { gte: filters.from } : {}),
                    ...(filters.to ? { lte: filters.to } : {}),
                  },
                }
              : {}),
          },
          orderBy: { requestedStart: 'asc' },
          take: 40,
        });
        return rows.map(asBooking);
      },

      async getBooking(companyId, bookingId) {
        const row = await prisma.bookingRequest.findFirst({
          where: scopedIdWhere(companyId, bookingId),
        });
        return row ? asBooking(row) : null;
      },

      async listProperties(companyId, query) {
        const q = String(query || '').trim();
        return prisma.property.findMany({
          where: {
            ...scopedCompanyWhere(companyId),
            ...(q
              ? {
                  OR: [
                    { address: { contains: q, mode: 'insensitive' } },
                    { clientName: { contains: q, mode: 'insensitive' } },
                    { postcode: { contains: q, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          select: { id: true, companyId: true, address: true, postcode: true, notes: true, clientName: true, clientEmail: true, clientPhone: true },
          take: 40,
        });
      },

      async searchWorkspace(companyId, query) {
        const scoped = requireCompanyId(companyId);
        const q = String(query || '').trim();
        if (q.length < 2) return [];
        const [clients, bookings, jobs, properties, cleaners] = await Promise.all([
          prisma.client.findMany({
            where: { companyId: scoped, name: { contains: q, mode: 'insensitive' } },
            select: { id: true, name: true, email: true },
            take: 8,
          }),
          prisma.bookingRequest.findMany({
            where: {
              companyId: scoped,
              OR: [
                { guestName: { contains: q, mode: 'insensitive' } },
                { address: { contains: q, mode: 'insensitive' } },
                { serviceType: { contains: q, mode: 'insensitive' } },
              ],
            },
            select: { id: true, guestName: true, status: true, requestedStart: true },
            take: 8,
          }),
          prisma.task.findMany({
            where: { companyId: scoped, title: { contains: q, mode: 'insensitive' } },
            select: { id: true, title: true, status: true },
            take: 8,
          }),
          prisma.property.findMany({
            where: { companyId: scoped, address: { contains: q, mode: 'insensitive' } },
            select: { id: true, address: true },
            take: 8,
          }),
          prisma.user.findMany({
            where: {
              companyId: scoped,
              role: 'CLEANER',
              OR: [
                { firstName: { contains: q, mode: 'insensitive' } },
                { lastName: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
              ],
            },
            select: { id: true, firstName: true, lastName: true, email: true },
            take: 8,
          }),
        ]);
        const hits: DomainSearchHit[] = [
          ...clients.map((row) => ({ type: 'client' as const, id: row.id, label: row.name, extra: row.email })),
          ...bookings.map((row) => ({
            type: 'booking' as const,
            id: row.id,
            label: row.guestName,
            extra: `${row.status} · ${row.requestedStart.toISOString()}`,
          })),
          ...jobs.map((row) => ({ type: 'job' as const, id: row.id, label: row.title, extra: row.status })),
          ...properties.map((row) => ({ type: 'property' as const, id: row.id, label: row.address })),
          ...cleaners.map((row) => ({
            type: 'cleaner' as const,
            id: row.id,
            label: [row.firstName, row.lastName].filter(Boolean).join(' ') || row.email || `Cleaner ${row.id}`,
          })),
        ];
        return hits.slice(0, 24);
      },

      async assignCleaner(companyId, taskId, cleanerId) {
        const task = await prisma.task.findFirst({
          where: scopedIdWhere(companyId, taskId),
        });
        if (!task) throw new Error('Job not found in this company');
        const cleaner = await prisma.user.findFirst({
          where: { ...scopedIdWhere(companyId, cleanerId), role: 'CLEANER', isActive: true },
          select: { id: true },
        });
        if (!cleaner) throw new Error('Cleaner not found in this company');

        const scheduledDate = task.scheduledDate || new Date();
        const validation = await validateAssignment(
          cleaner.id,
          task.id,
          scheduledDate,
          task.propertyId,
          task.estimatedDurationMinutes
        );
        const blocked = agentAssignmentBlock(validation.warnings);
        if (blocked) throw new Error(blocked.message);

        const previousCleanerId = task.assignedUserId;
        if (previousCleanerId === cleaner.id) {
          return { previousCleanerId };
        }
        if (previousCleanerId) {
          throw new Error('This job is already assigned');
        }

        const { reconcileTaskAssignments, notifyRetainedTaskAssignments } = await import('@/lib/task-assignments');
        const reconciled = await prisma.$transaction(async (tx) => {
          const claimed = await tx.task.updateMany({
            where: { id: task.id, companyId, assignedUserId: null },
            data: {
              assignedUserId: cleaner.id,
              status: task.status === 'PLANNED' || task.status === 'DRAFT' ? 'ASSIGNED' : task.status,
            },
          });
          if (claimed.count !== 1) {
            throw new Error('This job is already assigned');
          }
          return reconcileTaskAssignments({
            taskId: task.id,
            companyId,
            cleanerIds: [cleaner.id],
            reason: 'coowner_assign',
            tx,
          });
        }, { timeout: 20000 });
        if (reconciled.retainedUserIds.length) {
          await notifyRetainedTaskAssignments({
            companyId,
            taskId: task.id,
            retainedUserIds: reconciled.retainedUserIds,
            reason: 'coowner_assign',
          });
        }
        await sendTaskAssignmentNotifications(task.id, [cleaner.id]);
        return { previousCleanerId };
      },

      async createTask(companyId, input) {
        const scoped = requireCompanyId(companyId);
        const property = await prisma.property.findFirst({
          where: scopedIdWhere(scoped, input.propertyId),
          select: { id: true },
        });
        if (!property) throw new Error('Property not found in this company');
        const row = await prisma.task.create({
          data: {
            companyId: scoped,
            propertyId: property.id,
            title: input.title,
            description: input.description,
            scheduledDate: input.scheduledDate ? new Date(input.scheduledDate) : undefined,
            status: 'DRAFT',
          },
        });
        const { reactToTaskChange } = await import('./react-to-task');
        void reactToTaskChange(scoped, row.id);
        return asTask(row);
      },

      async messageCleaner(companyId, input) {
        const cleaner = await prisma.user.findFirst({
          where: { ...scopedIdWhere(companyId, input.cleanerId), role: 'CLEANER' },
          select: { id: true },
        });
        if (!cleaner) throw new Error('Cleaner not found in this company');
        const message = String(input.message || '').trim();
        if (!message) throw new Error('The message text is missing');

        const since = new Date(Date.now() - 10 * 60 * 1000);
        if (input.taskId) {
          const recent = await prisma.chatMessage.findFirst({
            where: { taskId: input.taskId, message, createdAt: { gte: since } },
            select: { id: true },
          });
          if (recent) return { delivered: true };
        } else {
          const recent = await prisma.notification.findFirst({
            where: { userId: cleaner.id, type: 'coowner_message', message, createdAt: { gte: since } },
            select: { id: true },
          });
          if (recent) return { delivered: true };
        }

        const settings = await prisma.coownerCompanySettings.findUnique({
          where: { companyId: requireCompanyId(companyId) },
          select: { notifyInApp: true },
        });

        if (input.taskId) {
          const task = await prisma.task.findFirst({
            where: scopedIdWhere(companyId, input.taskId),
            select: { id: true },
          });
          if (!task) throw new Error('Job not found in this company');
          const sent = await sendTaskThreadMessage({
            taskId: task.id,
            senderId: input.senderId,
            companyId: requireCompanyId(companyId),
            messageText: message,
            senderRole: input.senderRole as UserRole,
            senderName: input.senderName,
          });
          if (sent.ok) return { delivered: true };
          if (settings?.notifyInApp === false) return { delivered: false };
          try {
            await createNotification({
              userId: cleaner.id,
              title: 'Message from AI Workforce',
              message,
              type: 'coowner_message',
            });
            return { delivered: true };
          } catch {
            return { delivered: false };
          }
        }

        if (settings?.notifyInApp === false) return { delivered: false };
        try {
          await createNotification({
            userId: cleaner.id,
            title: 'Message from AI Workforce',
            message,
            type: 'coowner_message',
          });
          return { delivered: true };
        } catch {
          return { delivered: false };
        }
      },

      async listCleanerLocations(companyId) {
        return getCompanyCleanerLocations(requireCompanyId(companyId)).map((row) => ({
          userId: row.userId,
          taskId: row.taskId,
        }));
      },

      async getSupplyAlerts(companyId) {
        const forecast = await getCompanySupplyForecast(requireCompanyId(companyId));
        return forecast.items
          .filter((item) => item.status !== 'ok')
          .map((item) => ({
            id: item.supplyItemId,
            name: item.name,
            currentStock: item.currentStock,
            minStock: item.minStock,
          }));
      },

      async listSupplies(companyId) {
        const rows = await prisma.supplyItem.findMany({
          where: { companyId: requireCompanyId(companyId), isActive: true },
          orderBy: { name: 'asc' },
          take: 100,
        });
        return rows.map(asSupply);
      },

      async updateSupply(companyId, supplyId, patch) {
        const existing = await prisma.supplyItem.findFirst({
          where: { id: supplyId, companyId: requireCompanyId(companyId), isActive: true },
        });
        if (!existing) throw new Error('Supply not found in this company');
        const row = await prisma.supplyItem.update({
          where: { id: existing.id },
          data: {
            ...(patch.name != null ? { name: String(patch.name).trim().slice(0, 120) } : {}),
            ...(patch.currentStock != null ? { currentStock: Math.max(0, Math.floor(patch.currentStock)) } : {}),
            ...(patch.minStock != null ? { minStock: Math.max(0, Math.floor(patch.minStock)) } : {}),
          },
        });
        return asSupply(row);
      },

      async updateTask(companyId, taskId, patch) {
        const existing = await prisma.task.findFirst({ where: scopedIdWhere(companyId, taskId) });
        if (!existing) throw new Error('Job not found in this company');
        const nextStatus = patch.status ? resolveTaskStatusWrite(patch.status) : null;
        if (patch.status && !nextStatus) throw new Error('That job status is not allowed');
        if (nextStatus && !(TASK_STATUSES as readonly string[]).includes(nextStatus)) throw new Error('That job status is not allowed');
        const row = await prisma.task.update({
          where: { id: existing.id },
          data: {
            ...(patch.title != null ? { title: String(patch.title).trim().slice(0, 200) } : {}),
            ...(patch.description != null ? { description: String(patch.description).slice(0, 4000) } : {}),
            ...(nextStatus ? { status: nextStatus } : {}),
            ...(patch.scheduledDate !== undefined
              ? { scheduledDate: patch.scheduledDate ? new Date(patch.scheduledDate) : null }
              : {}),
          },
        });
        return asTask(row);
      },

      async updateClient(companyId, clientId, patch) {
        const existing = await prisma.client.findFirst({
          where: { id: clientId, companyId: requireCompanyId(companyId) },
        });
        if (!existing) throw new Error('Customer not found in this company');
        const row = await prisma.client.update({
          where: { id: existing.id },
          data: {
            ...(patch.name != null ? { name: String(patch.name).trim().slice(0, 160) } : {}),
            ...(patch.email !== undefined ? { email: patch.email } : {}),
            ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          },
        });
        return {
          id: row.id,
          companyId: row.companyId,
          name: row.name,
          email: row.email,
          phone: row.phone,
          notes: row.notes,
          isActive: row.isActive,
        };
      },

      async updateBooking(companyId, bookingId, patch) {
        const existing = await prisma.bookingRequest.findFirst({
          where: { id: bookingId, companyId: requireCompanyId(companyId) },
        });
        if (!existing) throw new Error('Booking not found in this company');
        const allowed = ['pending', 'approved', 'rejected', 'cancelled'];
        if (patch.status && !allowed.includes(patch.status)) throw new Error('That booking status is not allowed');
        const row = await prisma.bookingRequest.update({
          where: { id: existing.id },
          data: {
            ...(patch.status ? { status: patch.status } : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          },
        });
        return asBooking(row);
      },

      async updateIssue(companyId, issueId, patch) {
        const scoped = requireCompanyId(companyId);
        const existing = await prisma.note.findFirst({
          where: {
            id: issueId,
            noteType: 'issue',
            OR: [{ task: { companyId: scoped } }, { property: { companyId: scoped } }],
          },
        });
        if (!existing) throw new Error('Issue not found in this company');
        const allowed = ['OPEN', 'IN_PROGRESS', 'RESOLVED'];
        if (patch.status && !allowed.includes(patch.status)) throw new Error('That issue status is not allowed');
        const row = await prisma.note.update({
          where: { id: existing.id },
          data: { ...(patch.status ? { status: patch.status as typeof existing.status } : {}) },
        });
        return {
          id: row.id,
          taskId: row.taskId,
          propertyId: row.propertyId,
          content: row.content,
          noteType: row.noteType,
          status: row.status,
        } satisfies DomainNote;
      },

      async recommendCleaners(companyId, taskId) {
        const recs = await recommendCleanersForTask(taskId, requireCompanyId(companyId));
        const rows = [recs.recommended, ...recs.alternatives].filter(Boolean);
        return rows.map((row) => ({
          userId: row!.userId,
          name: row!.name,
          reason: row!.reason,
        }));
      },
    },
  };
}

function mapAction(row: {
  id: number;
  agentId: number;
  companyId: number;
  conversationId: number | null;
  toolName: string;
  args: unknown;
  resultSummary: string | null;
  reason: string | null;
  dataUsed: unknown;
  status: string;
  riskTier: string;
  approvedBy: number | null;
  reversible: boolean;
  undoPayload: unknown;
  idempotencyKey?: string | null;
  tokens: number;
  costCents: number;
}): CoownerActionRecord {
  return {
    id: row.id,
    agentId: row.agentId,
    companyId: row.companyId,
    conversationId: row.conversationId,
    toolName: row.toolName,
    args: jsonObject(row.args),
    resultSummary: row.resultSummary,
    reason: row.reason,
    dataUsed: row.dataUsed,
    status: row.status,
    riskTier: row.riskTier,
    approvedBy: row.approvedBy,
    reversible: row.reversible,
    undoPayload: row.undoPayload ? jsonObject(row.undoPayload) : null,
    idempotencyKey: row.idempotencyKey || null,
    tokens: row.tokens,
    costCents: row.costCents,
  };
}

function mapApproval(row: {
  id: number;
  actionId: number;
  agentId: number;
  companyId: number;
  status: string;
  requestedArgs: unknown;
  editedArgs: unknown;
  decidedBy: number | null;
  decidedAt: Date | null;
  expiresAt?: Date | null;
  createdAt?: Date;
}): CoownerApprovalRecord {
  return {
    id: row.id,
    actionId: row.actionId,
    agentId: row.agentId,
    companyId: row.companyId,
    status: row.status,
    requestedArgs: jsonObject(row.requestedArgs),
    editedArgs: row.editedArgs ? jsonObject(row.editedArgs) : null,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt,
    expiresAt: row.expiresAt || null,
    createdAt: row.createdAt,
  };
}

export { creditsFromTokens, estimateCostCents };
