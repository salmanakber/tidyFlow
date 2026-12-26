import type {
  BudgetSnapshot,
  CoownerActionRecord,
  CoownerAgentRecord,
  CoownerApprovalRecord,
  CoownerPermissionRecord,
} from './runtime-types';
import type { CoownerEvent } from './types';

export type DomainTask = {
  id: number;
  companyId: number;
  propertyId: number;
  title: string;
  description?: string | null;
  status: string;
  scheduledDate?: Date | string | null;
  assignedUserId?: number | null;
  estimatedDurationMinutes?: number | null;
};

export type DomainCleaner = {
  id: number;
  companyId: number;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  isActive: boolean;
};

export type DomainNote = {
  id: number;
  taskId?: number | null;
  propertyId?: number | null;
  content: string;
  noteType: string;
  status: string;
};

export type DomainPhoto = {
  id: number;
  taskId: number;
  photoType: string;
};

export type DomainProperty = {
  id: number;
  companyId: number;
  address: string;
  postcode?: string | null;
  notes?: string | null;
  clientName?: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
};

export type DomainInvoice = {
  id: number;
  companyId: number;
  status: string;
  totalAmount: number;
  taskId?: number | null;
};

export type DomainClient = {
  id: number;
  companyId: number;
  name: string;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  isActive: boolean;
};

export type DomainBooking = {
  id: number;
  companyId: number;
  clientId?: number | null;
  propertyId?: number | null;
  taskId?: number | null;
  guestName: string;
  guestEmail?: string | null;
  guestPhone?: string | null;
  address?: string | null;
  serviceType?: string | null;
  notes?: string | null;
  requestedStart: Date | string;
  requestedEnd?: Date | string | null;
  status: string;
  source: string;
};

export type DomainSupply = {
  id: number;
  companyId: number;
  name: string;
  unit: string;
  currentStock: number;
  minStock: number;
  isActive: boolean;
};

export type DomainSearchHit = {
  type: 'client' | 'booking' | 'job' | 'property' | 'cleaner';
  id: number;
  label: string;
  extra?: string | null;
};

export interface CoownerRuntime {
  getPlatformEnabled(): Promise<boolean>;
  getCompanyFlag(companyId: number): Promise<boolean>;
  getCompanyPlan(companyId: number): Promise<string | null>;
  getAgent(companyId: number, agentId: number): Promise<CoownerAgentRecord | null>;
  getPermissions(companyId: number, agentId: number): Promise<CoownerPermissionRecord[]>;
  getBudget(companyId: number, agent: CoownerAgentRecord): Promise<BudgetSnapshot>;
  recordUsage(
    companyId: number,
    agentId: number,
    usage: { tokensIn: number; tokensOut: number; creditsUsed: number; costCents: number }
  ): Promise<void>;
  createAction(input: Omit<CoownerActionRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<CoownerActionRecord>;
  updateAction(
    companyId: number,
    actionId: number,
    patch: Partial<CoownerActionRecord>
  ): Promise<CoownerActionRecord>;
  getAction(companyId: number, actionId: number): Promise<CoownerActionRecord | null>;
  findActionByIdempotencyKey(companyId: number, key: string): Promise<CoownerActionRecord | null>;
  createApproval(input: Omit<CoownerApprovalRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<CoownerApprovalRecord>;
  getApproval(companyId: number, approvalId: number): Promise<CoownerApprovalRecord | null>;
  getApprovalForAction(companyId: number, actionId: number): Promise<CoownerApprovalRecord | null>;
  updateApproval(
    companyId: number,
    approvalId: number,
    patch: Partial<CoownerApprovalRecord>
  ): Promise<CoownerApprovalRecord>;
  getBriefing(companyId: number, date: string): Promise<{ summary: unknown; narrative: string | null } | null>;
  emit(event: CoownerEvent): Promise<void>;
  domain: CoownerDomain;
}

export interface CoownerDomain {
  listTasks(companyId: number, filters?: { from?: Date; to?: Date; status?: string; cleanerId?: number }): Promise<DomainTask[]>;
  getTask(companyId: number, taskId: number): Promise<DomainTask | null>;
  listCleaners(companyId: number): Promise<DomainCleaner[]>;
  getCleaner(companyId: number, cleanerId: number): Promise<DomainCleaner | null>;
  getProperty(companyId: number, propertyId: number): Promise<DomainProperty | null>;
  listNotesForTask(companyId: number, taskId: number): Promise<DomainNote[]>;
  listPhotosForTask(companyId: number, taskId: number): Promise<DomainPhoto[]>;
  listOpenIssues(companyId: number): Promise<DomainNote[]>;
  listInvoices(companyId: number): Promise<DomainInvoice[]>;
  findInvoiceForTask(companyId: number, taskId: number): Promise<DomainInvoice | null>;
  createInvoiceDraft(
    companyId: number,
    input: { taskId: number; amount?: number; createdById: number }
  ): Promise<DomainInvoice>;
  sendInvoice(companyId: number, invoiceId: number): Promise<DomainInvoice>;
  listClients(companyId: number, query?: string): Promise<DomainClient[]>;
  getClient(companyId: number, clientId: number): Promise<DomainClient | null>;
  listBookings(
    companyId: number,
    filters?: { status?: string; from?: Date; to?: Date }
  ): Promise<DomainBooking[]>;
  getBooking(companyId: number, bookingId: number): Promise<DomainBooking | null>;
  listProperties(companyId: number, query?: string): Promise<DomainProperty[]>;
  searchWorkspace(companyId: number, query: string): Promise<DomainSearchHit[]>;
  assignCleaner(companyId: number, taskId: number, cleanerId: number): Promise<{ previousCleanerId: number | null }>;
  createTask(
    companyId: number,
    input: { propertyId: number; title: string; description?: string; scheduledDate?: string | null }
  ): Promise<DomainTask>;
  messageCleaner(
    companyId: number,
    input: { cleanerId: number; message: string; taskId?: number; senderId: number; senderRole: string; senderName: string }
  ): Promise<{ delivered: boolean }>;
  listCleanerLocations(companyId: number): Promise<Array<{ userId: number; taskId?: number }>>;
  getSupplyAlerts(companyId: number): Promise<Array<{ id?: number; name: string; currentStock: number; minStock: number }>>;
  listSupplies(companyId: number): Promise<DomainSupply[]>;
  updateSupply(
    companyId: number,
    supplyId: number,
    patch: { name?: string; currentStock?: number; minStock?: number }
  ): Promise<DomainSupply>;
  updateTask(
    companyId: number,
    taskId: number,
    patch: { title?: string; description?: string; status?: string; scheduledDate?: string | null }
  ): Promise<DomainTask>;
  updateClient(
    companyId: number,
    clientId: number,
    patch: { name?: string; email?: string | null; phone?: string | null; notes?: string | null }
  ): Promise<DomainClient>;
  updateBooking(
    companyId: number,
    bookingId: number,
    patch: { status?: string; notes?: string | null }
  ): Promise<DomainBooking>;
  updateIssue(companyId: number, issueId: number, patch: { status?: string }): Promise<DomainNote>;
  updateProperty(
    companyId: number,
    propertyId: number,
    patch: { address?: string; postcode?: string | null; notes?: string | null; clientName?: string | null; clientEmail?: string | null; clientPhone?: string | null }
  ): Promise<DomainProperty>;
  recommendCleaners(companyId: number, taskId: number): Promise<Array<{ userId: number; name: string; reason: string }>>;
}

export type { CoownerActionRecord, CoownerApprovalRecord };
