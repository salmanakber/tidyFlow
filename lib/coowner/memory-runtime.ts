import { evaluateBudget } from './budget';
import { requireCompanyId } from './scope';
import { resolveTaskStatusWrite, taskMatchesStatusFilter } from './task-status';
import type {
  CoownerDomain,
  CoownerRuntime,
  DomainCleaner,
  DomainBooking,
  DomainClient,
  DomainInvoice,
  DomainNote,
  DomainPhoto,
  DomainProperty,
  DomainSearchHit,
  DomainSupply,
  DomainTask,
} from './runtime';
import type { CoownerActionRecord, CoownerApprovalRecord } from './runtime-types';
import type { CoownerAgentRecord, CoownerEvent, CoownerPermissionRecord } from './types';

export type MemorySeed = {
  companies: Array<{ id: number; aiCoownerEnabled: boolean; planTier?: string }>;
  agents: CoownerAgentRecord[];
  permissions: Array<CoownerPermissionRecord & { agentId: number; companyId: number }>;
  tasks?: DomainTask[];
  cleaners?: DomainCleaner[];
  properties?: DomainProperty[];
  notes?: DomainNote[];
  photos?: DomainPhoto[];
  invoices?: DomainInvoice[];
  clients?: DomainClient[];
  bookings?: DomainBooking[];
  supplies?: DomainSupply[];
  briefings?: Array<{ companyId: number; date: string; summary: unknown; narrative: string | null }>;
  creditsUsedByAgent?: Record<number, number>;
  platformAiRequestsAllowed?: boolean;
  platformEnabled?: boolean;
};

export function createMemoryRuntime(seed: MemorySeed): CoownerRuntime & {
  events: CoownerEvent[];
  messages: Array<{ companyId: number; cleanerId: number; message: string }>;
  actions: CoownerActionRecord[];
  approvals: CoownerApprovalRecord[];
} {
  let nextActionId = 1;
  let nextApprovalId = 1;
  let nextTaskId = 1000;
  const events: CoownerEvent[] = [];
  const messages: Array<{ companyId: number; cleanerId: number; message: string }> = [];
  const actions: CoownerActionRecord[] = [];
  const approvals: CoownerApprovalRecord[] = [];
  const tasks = [...(seed.tasks || [])];
  const supplies = [...(seed.supplies || [])];
  const invoices = [...(seed.invoices || [])];
  let nextInvoiceId = Math.max(0, ...invoices.map((row) => row.id), 0) + 1;
  const creditsUsedByAgent = { ...(seed.creditsUsedByAgent || {}) };

  const domain: CoownerDomain = {
    async listTasks(companyId, filters) {
      const scoped = requireCompanyId(companyId);
      return tasks.filter((task) => {
        if (task.companyId !== scoped) return false;
        if (filters?.status && !taskMatchesStatusFilter(task.status, filters.status)) return false;
        if (filters?.cleanerId && task.assignedUserId !== filters.cleanerId) return false;
        if (filters?.from && task.scheduledDate && new Date(task.scheduledDate) < filters.from) return false;
        if (filters?.to && task.scheduledDate && new Date(task.scheduledDate) > filters.to) return false;
        return true;
      });
    },
    async getTask(companyId, taskId) {
      return tasks.find((task) => task.companyId === requireCompanyId(companyId) && task.id === taskId) || null;
    },
    async listCleaners(companyId) {
      return (seed.cleaners || []).filter((c) => c.companyId === requireCompanyId(companyId));
    },
    async getCleaner(companyId, cleanerId) {
      return (
        (seed.cleaners || []).find(
          (c) => c.companyId === requireCompanyId(companyId) && c.id === cleanerId
        ) || null
      );
    },
    async getProperty(companyId, propertyId) {
      return (
        (seed.properties || []).find(
          (p) => p.companyId === requireCompanyId(companyId) && p.id === propertyId
        ) || null
      );
    },
    async listNotesForTask(companyId, taskId) {
      const task = await domain.getTask(companyId, taskId);
      if (!task) return [];
      return (seed.notes || []).filter((n) => n.taskId === taskId);
    },
    async listPhotosForTask(companyId, taskId) {
      const task = await domain.getTask(companyId, taskId);
      if (!task) return [];
      return (seed.photos || []).filter((p) => p.taskId === taskId);
    },
    async listOpenIssues(companyId) {
      const scoped = requireCompanyId(companyId);
      const companyTaskIds = new Set(tasks.filter((t) => t.companyId === scoped).map((t) => t.id));
      const companyPropertyIds = new Set(
        (seed.properties || []).filter((p) => p.companyId === scoped).map((p) => p.id)
      );
      return (seed.notes || []).filter(
        (n) =>
          n.noteType === 'issue' &&
          ((n.taskId && companyTaskIds.has(n.taskId)) ||
            (n.propertyId && companyPropertyIds.has(n.propertyId)))
      );
    },
    async listInvoices(companyId) {
      return invoices.filter((i) => i.companyId === requireCompanyId(companyId));
    },
    async findInvoiceForTask(companyId, taskId) {
      const task = await domain.getTask(companyId, taskId);
      if (!task) return null;
      return (
        invoices.find(
          (row) =>
            row.companyId === requireCompanyId(companyId) &&
            row.taskId === taskId &&
            row.status !== 'void'
        ) || null
      );
    },
    async createInvoiceDraft(companyId, input) {
      const task = await domain.getTask(companyId, input.taskId);
      if (!task) throw new Error('Job not found in this company');
      const existing = await domain.findInvoiceForTask(companyId, input.taskId);
      if (existing) return existing;
      const invoice = {
        id: nextInvoiceId++,
        companyId: requireCompanyId(companyId),
        status: 'draft',
        totalAmount: Number(input.amount || 0),
        taskId: task.id,
      };
      invoices.push(invoice);
      return invoice;
    },
    async sendInvoice(companyId, invoiceId) {
      const invoice = invoices.find(
        (row) => row.companyId === requireCompanyId(companyId) && row.id === invoiceId
      );
      if (!invoice) throw new Error('Invoice not found in this company');
      if (invoice.status === 'sent' || invoice.status === 'paid') return invoice;
      invoice.status = 'sent';
      return invoice;
    },
    async listClients(companyId, query) {
      const q = String(query || '').trim().toLowerCase();
      return (seed.clients || []).filter((row) => {
        if (row.companyId !== requireCompanyId(companyId)) return false;
        if (!q) return true;
        return [row.name, row.email, row.phone].some((value) => String(value || '').toLowerCase().includes(q));
      });
    },
    async getClient(companyId, clientId) {
      return (
        (seed.clients || []).find(
          (row) => row.companyId === requireCompanyId(companyId) && row.id === clientId
        ) || null
      );
    },
    async listBookings(companyId, filters) {
      return (seed.bookings || []).filter((row) => {
        if (row.companyId !== requireCompanyId(companyId)) return false;
        if (filters?.status && row.status !== filters.status) return false;
        if (filters?.from && new Date(row.requestedStart) < filters.from) return false;
        if (filters?.to && new Date(row.requestedStart) > filters.to) return false;
        return true;
      });
    },
    async getBooking(companyId, bookingId) {
      return (
        (seed.bookings || []).find(
          (row) => row.companyId === requireCompanyId(companyId) && row.id === bookingId
        ) || null
      );
    },
    async updateProperty(companyId, propertyId, patch) {
      const property = (seed.properties || []).find((row) => row.companyId === requireCompanyId(companyId) && row.id === propertyId);
      if (!property) throw new Error('Property not found in this company');
      if (patch.address != null) property.address = patch.address;
      if (patch.postcode !== undefined) property.postcode = patch.postcode;
      if (patch.notes !== undefined) property.notes = patch.notes;
      if (patch.clientName !== undefined) property.clientName = patch.clientName;
      if (patch.clientEmail !== undefined) property.clientEmail = patch.clientEmail;
      if (patch.clientPhone !== undefined) property.clientPhone = patch.clientPhone;
      return property;
    },
    async listProperties(companyId, query) {
      const q = String(query || '').trim().toLowerCase();
      return (seed.properties || []).filter((row) => {
        if (row.companyId !== requireCompanyId(companyId)) return false;
        if (!q) return true;
        return row.address.toLowerCase().includes(q);
      });
    },
    async searchWorkspace(companyId, query) {
      const scoped = requireCompanyId(companyId);
      const q = String(query || '').trim().toLowerCase();
      if (q.length < 2) return [];
      const hits: DomainSearchHit[] = [];
      for (const row of seed.clients || []) {
        if (row.companyId === scoped && row.name.toLowerCase().includes(q)) {
          hits.push({ type: 'client', id: row.id, label: row.name, extra: row.email });
        }
      }
      for (const row of seed.bookings || []) {
        if (row.companyId === scoped && row.guestName.toLowerCase().includes(q)) {
          hits.push({ type: 'booking', id: row.id, label: row.guestName, extra: row.status });
        }
      }
      for (const row of tasks) {
        if (row.companyId === scoped && row.title.toLowerCase().includes(q)) {
          hits.push({ type: 'job', id: row.id, label: row.title, extra: row.status });
        }
      }
      for (const row of seed.properties || []) {
        if (row.companyId === scoped && row.address.toLowerCase().includes(q)) {
          hits.push({ type: 'property', id: row.id, label: row.address });
        }
      }
      for (const row of seed.cleaners || []) {
        const name = `${row.firstName || ''} ${row.lastName || ''}`.trim();
        if (row.companyId === scoped && name.toLowerCase().includes(q)) {
          hits.push({ type: 'cleaner', id: row.id, label: name || `Cleaner ${row.id}` });
        }
      }
      return hits.slice(0, 24);
    },
    async assignCleaner(companyId, taskId, cleanerId) {
      const task = await domain.getTask(companyId, taskId);
      const cleaner = await domain.getCleaner(companyId, cleanerId);
      if (!task || !cleaner) throw new Error('Job or cleaner not found in this company');
      const previousCleanerId = task.assignedUserId ?? null;
      if (previousCleanerId === cleanerId) return { previousCleanerId };
      if (previousCleanerId) throw new Error('This job is already assigned');
      task.assignedUserId = cleanerId;
      task.status = task.status === 'PLANNED' || task.status === 'DRAFT' ? 'ASSIGNED' : task.status;
      return { previousCleanerId };
    },
    async createTask(companyId, input) {
      const property = await domain.getProperty(companyId, input.propertyId);
      if (!property) throw new Error('Property not found in this company');
      const task: DomainTask = {
        id: nextTaskId++,
        companyId: requireCompanyId(companyId),
        propertyId: property.id,
        title: input.title,
        description: input.description || null,
        status: 'DRAFT',
        scheduledDate: input.scheduledDate || null,
        assignedUserId: null,
      };
      tasks.push(task);
      return task;
    },
    async messageCleaner(companyId, input) {
      const cleaner = await domain.getCleaner(companyId, input.cleanerId);
      if (!cleaner) throw new Error('Cleaner not found in this company');
      const message = String(input.message || '').trim();
      if (!message) return { delivered: false };
      const duplicate = messages.find(
        (row) => row.companyId === requireCompanyId(companyId) && row.cleanerId === cleaner.id && row.message === message
      );
      if (duplicate) return { delivered: true };
      messages.push({ companyId: requireCompanyId(companyId), cleanerId: cleaner.id, message });
      return { delivered: true };
    },
    async listCleanerLocations(companyId) {
      requireCompanyId(companyId);
      return [];
    },
    async getSupplyAlerts(companyId) {
      return supplies
        .filter((item) => item.companyId === requireCompanyId(companyId) && item.currentStock <= item.minStock)
        .map((item) => ({ id: item.id, name: item.name, currentStock: item.currentStock, minStock: item.minStock }));
    },
    async listSupplies(companyId) {
      return supplies.filter((item) => item.companyId === requireCompanyId(companyId) && item.isActive);
    },
    async updateSupply(companyId, supplyId, patch) {
      const item = supplies.find((row) => row.companyId === requireCompanyId(companyId) && row.id === supplyId);
      if (!item) throw new Error('Supply not found in this company');
      if (patch.name != null) item.name = String(patch.name);
      if (patch.currentStock != null) item.currentStock = Math.max(0, Math.floor(patch.currentStock));
      if (patch.minStock != null) item.minStock = Math.max(0, Math.floor(patch.minStock));
      return item;
    },
    async updateTask(companyId, taskId, patch) {
      const task = tasks.find((row) => row.companyId === requireCompanyId(companyId) && row.id === taskId);
      if (!task) throw new Error('Job not found in this company');
      if (patch.title != null) task.title = patch.title;
      if (patch.description != null) task.description = patch.description;
      if (patch.status != null) {
        const nextStatus = resolveTaskStatusWrite(patch.status);
        if (!nextStatus) throw new Error('That job status is not allowed');
        task.status = nextStatus;
      }
      if (patch.scheduledDate !== undefined) task.scheduledDate = patch.scheduledDate;
      return task;
    },
    async updateClient(companyId, clientId, patch) {
      const client = (seed.clients || []).find((row) => row.companyId === requireCompanyId(companyId) && row.id === clientId);
      if (!client) throw new Error('Customer not found in this company');
      if (patch.name != null) client.name = patch.name;
      if (patch.email !== undefined) client.email = patch.email;
      if (patch.phone !== undefined) client.phone = patch.phone;
      if (patch.notes !== undefined) client.notes = patch.notes;
      return client;
    },
    async updateBooking(companyId, bookingId, patch) {
      const booking = (seed.bookings || []).find((row) => row.companyId === requireCompanyId(companyId) && row.id === bookingId);
      if (!booking) throw new Error('Booking not found in this company');
      if (patch.status != null) booking.status = patch.status;
      if (patch.notes !== undefined) booking.notes = patch.notes;
      return booking;
    },
    async updateIssue(companyId, issueId, patch) {
      const issue = (seed.notes || []).find((row) => row.id === issueId);
      if (!issue) throw new Error('Issue not found in this company');
      if (patch.status != null) issue.status = patch.status;
      return issue;
    },
    async recommendCleaners(companyId, taskId) {
      const task = await domain.getTask(companyId, taskId);
      if (!task) return [];
      const cleaners = await domain.listCleaners(companyId);
      return cleaners.slice(0, 3).map((c) => ({
        userId: c.id,
        name: c.firstName || `Cleaner ${c.id}`,
        reason: 'Available in this company',
      }));
    },
  };

  return {
    events,
    messages,
    actions,
    approvals,
    domain,
    async getPlatformEnabled() {
      return seed.platformEnabled !== false;
    },
    async getCompanyFlag(companyId) {
      return seed.companies.find((c) => c.id === requireCompanyId(companyId))?.aiCoownerEnabled === true;
    },
    async getCompanyPlan(companyId) {
      return seed.companies.find((c) => c.id === requireCompanyId(companyId))?.planTier || 'PREMIUM';
    },
    async getAgent(companyId, agentId) {
      return (
        seed.agents.find((a) => a.companyId === requireCompanyId(companyId) && a.id === agentId) || null
      );
    },
    async getPermissions(companyId, agentId) {
      return seed.permissions.filter(
        (p) => p.companyId === requireCompanyId(companyId) && p.agentId === agentId
      );
    },
    async getBudget(_companyId, agent) {
      return evaluateBudget({
        creditsUsed: creditsUsedByAgent[agent.id] || 0,
        creditLimit: agent.monthlyCreditLimit,
        costCentsUsed: 0,
        budgetCents: agent.monthlyBudgetCents,
        platformAiRequestsAllowed: seed.platformAiRequestsAllowed !== false,
      });
    },
    async recordUsage(_companyId, agentId, usage) {
      creditsUsedByAgent[agentId] = (creditsUsedByAgent[agentId] || 0) + usage.creditsUsed;
    },
    async createAction(input) {
      const row = { ...input, id: nextActionId++ } as CoownerActionRecord;
      actions.push(row);
      return row;
    },
    async updateAction(companyId, actionId, patch) {
      const row = actions.find((a) => a.id === actionId && a.companyId === requireCompanyId(companyId));
      if (!row) throw new Error('Action not found');
      Object.assign(row, patch);
      return row;
    },
    async getAction(companyId, actionId) {
      return actions.find((a) => a.id === actionId && a.companyId === requireCompanyId(companyId)) || null;
    },
    async findActionByIdempotencyKey(companyId, key) {
      return (
        actions.find((a) => a.companyId === requireCompanyId(companyId) && a.idempotencyKey === key) || null
      );
    },
    async createApproval(input) {
      const existing = approvals.find(
        (row) => row.companyId === requireCompanyId(input.companyId) && row.actionId === input.actionId
      );
      if (existing) return existing;
      const row = { ...input, id: nextApprovalId++ } as CoownerApprovalRecord;
      approvals.push(row);
      return row;
    },
    async getApproval(companyId, approvalId) {
      return (
        approvals.find((a) => a.id === approvalId && a.companyId === requireCompanyId(companyId)) || null
      );
    },
    async getApprovalForAction(companyId, actionId) {
      return (
        approvals.find((a) => a.actionId === actionId && a.companyId === requireCompanyId(companyId)) || null
      );
    },
    async updateApproval(companyId, approvalId, patch) {
      const row = approvals.find(
        (a) => a.id === approvalId && a.companyId === requireCompanyId(companyId)
      );
      if (!row) throw new Error('Approval not found');
      Object.assign(row, patch);
      return row;
    },
    async getBriefing(companyId, date) {
      return (
        (seed.briefings || []).find(
          (b) => b.companyId === requireCompanyId(companyId) && b.date === date
        ) || null
      );
    },
    async emit(event) {
      events.push(event);
    },
  };
}
