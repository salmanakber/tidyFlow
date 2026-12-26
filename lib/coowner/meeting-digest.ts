import type { Prisma, TaskStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { canAccessAiWorkforce, isAiCoownerGloballyEnabled } from './flags';
import type { CapabilityKey } from './roles';
import { startOfCompanyLocalDay } from './time';
import type { CoownerActor, CoownerPermissionRecord, CoownerRole } from './types';
import { looksLikePromptInjection, wrapUntrustedData } from './untrusted';

const TTL_MS = 30_000;
const DEADLINE_MS = 2_000;
const MAX_ROOMS = 64;
const MAX_FLIGHTS = 3;
const TOP = 3;
const DONE: TaskStatus[] = ['COMPLETED', 'APPROVED', 'ARCHIVED'];

type Domain = Extract<CapabilityKey, `${string}.read`>;
const focus: Record<CoownerRole, Domain[]> = {
  dispatcher: ['jobs.read', 'cleaners.read', 'issues.read'],
  operations: ['jobs.read', 'issues.read', 'supplies.read', 'bookings.read', 'cleaners.read'],
  customer_care: ['bookings.read', 'clients.read', 'issues.read'],
  finance: ['reports.read', 'clients.read', 'jobs.read'],
  hr: ['cleaners.read', 'jobs.read'],
  insights: ['jobs.read', 'reports.read', 'clients.read', 'bookings.read', 'issues.read'],
  custom: ['jobs.read', 'cleaners.read', 'bookings.read', 'clients.read', 'issues.read', 'supplies.read', 'reports.read'],
};

// Stricter than interactive tools: never request approval or try to interpret
// conditional grants in a speculative read. Recompute this on every cache hit.
function scope(role: string, permissions: CoownerPermissionRecord[]) {
  const allowed = (capability: CapabilityKey) => {
    const row = permissions.find((p) => p.capability === capability);
    const limits = row?.limits;
    return row?.mode === 'auto' && (limits == null ||
      (typeof limits === 'object' && !Array.isArray(limits) && Object.keys(limits).length === 0));
  };
  const domains = Object.hasOwn(focus, role) ? focus[role as CoownerRole].filter(allowed) : [];
  const activity = domains.length > 0 && allowed('background.execute');
  return { domains, activity, key: `${role}:${domains.join(',')}:${activity}` };
}

type Digest = { scopeKey: string; text: string };
type Room = { expires: number; agents: Map<number, Digest> };
// Next can load meeting creation, turns and writes from separate route bundles.
const shared = globalThis as typeof globalThis & {
  coownerMeetingDigests?: { rooms: Map<string, Room>; flights: Map<string, symbol>; active: number };
};
const cache = shared.coownerMeetingDigests ??= { rooms: new Map(), flights: new Map(), active: 0 };

function roomKey(actor: CoownerActor, meetingId: number) {
  if (!canAccessAiWorkforce(actor.role) || !isAiCoownerGloballyEnabled()) return '';
  if (![actor.companyId, actor.userId, meetingId].every((id) => Number.isSafeInteger(id) && id > 0)) return '';
  return `${actor.companyId}:${meetingId}:${actor.userId}`;
}

function label(value: string) {
  const text = value.slice(0, 128).replace(/[<>\s]+/g, ' ').trim();
  return looksLikePromptInjection(text) ? '' : text.slice(0, 48);
}

async function metric(
  tx: Prisma.TransactionClient, domain: Domain, companyId: number, start: Date, end: Date
): Promise<string> {
  switch (domain) {
    case 'jobs.read': {
      const today = { companyId, scheduledDate: { gte: start, lt: end } };
      const groups = await tx.task.groupBy({ by: ['status'], where: today, _count: true });
      const total = groups.reduce((n, g) => n + g._count, 0);
      const done = groups.reduce((n, g) => n + (DONE.includes(g.status) ? g._count : 0), 0);
      const where = { ...today, status: { notIn: DONE }, assignedUserId: null, taskAssignments: { none: {} } };
      const count = await tx.task.count({ where });
      const jobs = count ? await tx.task.findMany({
        where, select: { id: true, title: true, scheduledDate: true },
        orderBy: [{ scheduledDate: 'asc' }, { id: 'asc' }], take: TOP,
      }) : [];
      return `Jobs today: ${done}/${total} done, ${count} open unassigned` +
        jobs.map((j) => `; #${j.id} ${label(j.title)} ${j.scheduledDate?.toISOString()}`).join('');
    }
    case 'bookings.read': {
      const where = { companyId, status: 'pending' };
      const count = await tx.bookingRequest.count({ where });
      const rows = count ? await tx.bookingRequest.findMany({
        where, select: { id: true, requestedStart: true },
        orderBy: [{ requestedStart: 'asc' }, { id: 'asc' }], take: TOP,
      }) : [];
      return `Pending bookings: ${count}` + rows.map((b) => `; #${b.id} ${b.requestedStart.toISOString()}`).join('');
    }
    case 'issues.read': {
      const where: Prisma.NoteWhereInput = {
        noteType: 'issue', status: { in: ['OPEN', 'IN_PROGRESS'] },
        OR: [{ task: { companyId } }, { property: { companyId } }],
      };
      const count = await tx.note.count({ where });
      const rows = count ? await tx.note.findMany({
        where, select: { id: true, severity: true },
        orderBy: [{ severity: 'desc' }, { id: 'desc' }], take: TOP,
      }) : [];
      return `Open issues: ${count}` + rows.map((i) => `; #${i.id} ${i.severity}`).join('');
    }
    case 'supplies.read': {
      const where = { companyId, isActive: true, currentStock: { lte: tx.supplyItem.fields.minStock } };
      const count = await tx.supplyItem.count({ where });
      const rows = count ? await tx.supplyItem.findMany({
        where, select: { id: true, name: true, currentStock: true, minStock: true },
        orderBy: [{ currentStock: 'asc' }, { id: 'asc' }], take: TOP,
      }) : [];
      return `Supplies at/below minimum: ${count}` +
        rows.map((s) => `; #${s.id} ${label(s.name)} ${s.currentStock}/${s.minStock}`).join('');
    }
    case 'cleaners.read':
      return `Active cleaners: ${await tx.user.count({ where: { companyId, role: 'CLEANER', isActive: true } })}`;
    case 'clients.read':
      return `Active customers: ${await tx.client.count({ where: { companyId, isActive: true } })}`;
    case 'reports.read': {
      const groups = await tx.clientInvoice.groupBy({
        by: ['currency', 'status'], where: { companyId, status: { in: ['paid', 'sent'], mode: 'insensitive' } },
        _count: true, _sum: { totalAmount: true },
        orderBy: [{ _sum: { totalAmount: 'desc' } }, { currency: 'asc' }, { status: 'asc' }], take: TOP,
      });
      return groups.length ? 'Largest paid/sent invoice groups: ' + groups.map((g) =>
        `${g._count} ${g.status} ${label(g.currency)} ${g._sum.totalAmount}`
      ).join('; ') : 'No paid or sent invoices';
    }
  }
}

async function loadRoom(tx: Prisma.TransactionClient, actor: CoownerActor, meetingId: number): Promise<Room | null> {
  const { companyId, userId } = actor;
  // Also stop individual queries at PostgreSQL, not just the JS publication timer.
  await tx.$executeRaw`SET LOCAL statement_timeout = '1200ms'`;
  const meeting = await tx.coownerMeeting.findFirst({
    where: {
      companyId, id: meetingId, hostUserId: userId, status: 'live',
      host: { companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
      company: { aiCoownerEnabled: true },
    },
    select: { company: { select: { adminConfiguration: { select: { timezone: true } } } } },
  });
  if (!meeting) return null;
  // runtime.getPermissions backfills defaults. A cache fill must be read-only.
  const agents = await tx.coownerAgent.findMany({
    where: { companyId, status: 'active', name: { not: 'TidyFlow MCP' } }, orderBy: { id: 'asc' }, take: 8,
    select: {
      id: true, role: true,
      permissions: { where: { companyId }, select: { capability: true, mode: true, limits: true } },
    },
  });
  const targets = agents.map((agent) => ({
    id: agent.id, ...scope(agent.role, agent.permissions as CoownerPermissionRecord[]),
  }));
  const now = new Date();
  const zone = meeting.company.adminConfiguration?.timezone || 'UTC';
  const start = startOfCompanyLocalDay(zone, now);
  const end = startOfCompanyLocalDay(zone, new Date(start.getTime() + 30 * 3_600_000));
  const room: Room = { agents: new Map(), expires: Math.min(now.getTime() + TTL_MS, end.getTime()) };
  // Share aggregates only inside this fill. Each agent receives just its own allowed lines.
  const metrics = new Map<Domain, string>();
  for (const domain of new Set(targets.flatMap((t) => t.domains))) {
    metrics.set(domain, await metric(tx, domain, companyId, start, end));
  }
  const ids = targets.filter((t) => t.activity).map((t) => t.id);
  const activity = ids.length ? await tx.coownerAction.groupBy({
    by: ['agentId', 'status'], _count: true,
    where: {
      companyId, agentId: { in: ids }, riskTier: { not: 'read' }, reason: { startsWith: 'Background' },
      createdAt: { gte: new Date(now.getTime() - 86_400_000) }, status: { in: ['executed', 'failed', 'awaiting_approval'] },
    },
  }) : [];
  for (const target of targets) {
    const lines = target.domains.map((domain) => metrics.get(domain));
    const recent = activity.filter((g) => g.agentId === target.id).map((g) => `${g._count} ${g.status}`);
    if (target.activity && recent.length) lines.push(`My background actions started in last 24h: ${recent.join(', ')}`);
    if (!lines.length) continue;
    const body = [`As of ${now.toISOString()}; lists show up to ${TOP} examples.`, ...lines].join('\n');
    room.agents.set(target.id, { scopeKey: target.key, text: wrapUntrustedData('meeting_digest', target.id, body) });
  }
  return room;
}

// Call only after requireCoownerActor (plan and platform gates). Never wait for a fill.
export function warmMeetingDigests(actor: CoownerActor, meetingId: number): void {
  const key = roomKey(actor, meetingId);
  if (!key || cache.rooms.get(key)?.expires > Date.now()) return;
  refresh(actor, meetingId, key);
}

function refresh(actor: CoownerActor, meetingId: number, key: string) {
  if (cache.flights.has(key) || cache.active >= MAX_FLIGHTS) return;
  const token = Symbol();
  cache.flights.set(key, token);
  cache.active++;
  const deadline = Date.now() + DEADLINE_MS;
  const forget = () => {
    if (cache.flights.get(key) === token) cache.flights.delete(key);
  };
  const timer = setTimeout(forget, DEADLINE_MS);
  const host = { ...actor };
  void Promise.resolve().then(() => {
    if (cache.flights.get(key) !== token) return null;
    return prisma.$transaction((tx) => loadRoom(tx, host, meetingId), {
      maxWait: 250, timeout: 1_700, isolationLevel: 'RepeatableRead',
    });
  }).then((room) => {
    if (!room || cache.flights.get(key) !== token || Date.now() >= deadline) return;
    cache.rooms.delete(key);
    if (cache.rooms.size >= MAX_ROOMS) cache.rooms.delete(cache.rooms.keys().next().value);
    cache.rooms.set(key, room);
  }).catch(() => {
    // A cold, overloaded or unavailable database leaves the turn on its normal tool path.
  }).finally(() => {
    clearTimeout(timer);
    forget();
    // An invalidated transaction still occupies a slot until Prisma releases it.
    cache.active--;
  });
}

export function readMeetingDigest(
  actor: CoownerActor, meetingId: number, agentId: number, role: string, permissions: CoownerPermissionRecord[]
): string {
  const key = roomKey(actor, meetingId);
  if (!key || !Number.isSafeInteger(agentId) || agentId <= 0) return '';
  const current = scope(role, permissions);
  const room = cache.rooms.get(key);
  const digest = room?.agents.get(agentId);
  if (digest && room.expires > Date.now() && digest.scopeKey === current.key) return digest.text;
  if (digest) room.agents.delete(agentId);
  if (current.domains.length) refresh(actor, meetingId, key);
  return '';
}

export function invalidateMeetingDigests(companyId: number, meetingId?: number): void {
  const prefix = meetingId === undefined ? `${companyId}:` : `${companyId}:${meetingId}:`;
  for (const key of cache.rooms.keys()) if (key.startsWith(prefix)) cache.rooms.delete(key);
  for (const key of cache.flights.keys()) if (key.startsWith(prefix)) cache.flights.delete(key);
}
