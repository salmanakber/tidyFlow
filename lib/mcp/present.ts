import type { CoownerRuntime, DomainCleaner, DomainProperty, DomainTask } from '@/lib/coowner/runtime';

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PLANNED: 'Planned',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  SUBMITTED: 'Submitted',
  COMPLETED: 'Completed',
  APPROVED: 'Approved',
  ARCHIVED: 'Archived',
  QA_REVIEW: 'Waiting for review',
  OPEN: 'Open',
  RESOLVED: 'Resolved',
  pending: 'Waiting',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  draft: 'Draft',
  sent: 'Sent',
  paid: 'Paid',
  overdue: 'Overdue',
};

const CAPABILITY_LABELS: Record<string, string> = {
  'jobs.read': 'Viewing jobs',
  'cleaners.read': 'Viewing staff',
  'clients.read': 'Viewing customers',
  'bookings.read': 'Viewing bookings',
  'reports.read': 'Viewing reports',
  'issues.read': 'Viewing issues',
  'supplies.read': 'Viewing supplies',
  'scheduling.assign': 'Assigning jobs',
  'jobs.write': 'Updating jobs',
  'tasks.write': 'Creating jobs',
  'issues.write': 'Updating issues',
  'messaging.cleaners': 'Messaging staff',
  'clients.write': 'Updating customers',
  'bookings.write': 'Updating bookings',
  'messaging.clients': 'Messaging customers',
  'invoicing.draft': 'Creating invoices',
  'invoicing.send': 'Sending invoices',
  'supplies.write': 'Updating supplies',
  'properties.write': 'Updating properties',
};

const HANDLE_KEYS = /^(id|.*Id|toolRef|dataUsed|undoPayload|approvalId|actionId)$/;

export const MCP_OWNER_LANGUAGE = [
  'When speaking to the owner, use job titles, property names, customer names and staff names.',
  'Never mention job numbers, record numbers, status codes, or internal field names.',
  'Internal references are only for calling tools.',
].join(' ');

function cleanerName(cleaner?: DomainCleaner | null) {
  if (!cleaner) return null;
  return [cleaner.firstName, cleaner.lastName].filter(Boolean).join(' ') || cleaner.email || 'Staff member';
}

function propertyLabel(property?: DomainProperty | null) {
  if (!property) return 'Property';
  return property.clientName?.trim() || property.address || 'Property';
}

function statusLabel(status: unknown) {
  const raw = String(status || '').trim();
  if (!raw) return '';
  return (
    STATUS_LABELS[raw] ||
    STATUS_LABELS[raw.toUpperCase()] ||
    raw.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase())
  );
}

function whenLabel(value: unknown) {
  if (!value) return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function jobLabel(task: DomainTask, property?: DomainProperty | null) {
  return `${task.title} at ${propertyLabel(property)}`;
}

export function humanizeMcpReason(reason?: string | null) {
  const text = String(reason || '').trim();
  if (!text) return text;
  if (text === 'This capability is set to ask first') {
    return 'Waiting for the owner to confirm this in TidyFlow.';
  }
  if (text === 'MCP writes are turned off' || text === 'This action is not available through MCP') {
    return 'This action is not available from Claude or ChatGPT right now.';
  }
  if (text.startsWith('Token is missing')) {
    return 'This connection is not allowed to do that.';
  }
  if (text.startsWith('Unknown tool')) {
    return 'That action is not available.';
  }
  if (/MCP rate limit|MCP message limit/.test(text)) {
    return 'Too many requests just now. Please try again shortly.';
  }
  const denied = text.match(/^([a-z]+\.[a-z]+) is turned off for /i);
  if (denied) {
    return `${CAPABILITY_LABELS[denied[1]] || 'This action'} is turned off for Claude and ChatGPT. The owner can change this in AI Workforce Team.`;
  }
  if (/TidyFlow MCP/i.test(text)) return text.replace(/TidyFlow MCP/gi, 'Claude and ChatGPT');
  return text.replace(/\b(taskId|cleanerId|propertyId|clientId|bookingId|invoiceId|supplyId|issueId)\b/g, 'the matching record');
}

async function jobView(runtime: CoownerRuntime, companyId: number, task: DomainTask) {
  const [property, cleaner] = await Promise.all([
    runtime.domain.getProperty(companyId, task.propertyId),
    task.assignedUserId ? runtime.domain.getCleaner(companyId, task.assignedUserId) : Promise.resolve(null),
  ]);
  return {
    job: task.title,
    property: propertyLabel(property),
    address: property?.address || null,
    customer: property?.clientName || null,
    cleaner: cleanerName(cleaner) || 'Unassigned',
    status: statusLabel(task.status),
    when: whenLabel(task.scheduledDate),
    label: jobLabel(task, property),
    toolRef: {
      taskId: task.id,
      propertyId: task.propertyId,
      cleanerId: task.assignedUserId || null,
    },
  };
}

async function jobsFromIds(runtime: CoownerRuntime, companyId: number, ids: unknown) {
  if (!Array.isArray(ids)) return ids;
  const views = [];
  for (const id of ids) {
    const task = await runtime.domain.getTask(companyId, Number(id));
    if (task) views.push(await jobView(runtime, companyId, task));
  }
  return views;
}

function stripUntrustedIds(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(/ id="[^"]*"/g, '');
  }
  if (Array.isArray(value)) return value.map(stripUntrustedIds);
  if (!value || typeof value !== 'object') return value;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    next[key] = stripUntrustedIds(item);
  }
  return next;
}

function splitHandles(value: unknown, handles: Record<string, unknown>[] = []): { owner: unknown; handles: Record<string, unknown>[] } {
  if (Array.isArray(value)) {
    return { owner: value.map((item) => splitHandles(item, handles).owner), handles };
  }
  if (!value || typeof value !== 'object') return { owner: value, handles };
  const owner: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'toolRef' && item && typeof item === 'object') {
      handles.push(item as Record<string, unknown>);
      continue;
    }
    if (HANDLE_KEYS.test(key)) {
      if (item != null) handles.push({ [key]: item });
      continue;
    }
    owner[key] = splitHandles(item, handles).owner;
  }
  return { owner, handles };
}

export async function presentPendingAction(
  runtime: CoownerRuntime,
  companyId: number,
  toolName: string,
  args: Record<string, unknown>,
  reason?: string
) {
  const parts = [humanizeMcpReason(reason) || 'Waiting for the owner to confirm this in TidyFlow.'];
  if (args.taskId != null) {
    const task = await runtime.domain.getTask(companyId, Number(args.taskId));
    if (task) {
      const view = await jobView(runtime, companyId, task);
      parts.push(view.label);
    }
  }
  if (args.cleanerId != null) {
    const cleaner = await runtime.domain.getCleaner(companyId, Number(args.cleanerId));
    const name = cleanerName(cleaner);
    if (name) parts.push(name);
  }
  if (args.propertyId != null) {
    const property = await runtime.domain.getProperty(companyId, Number(args.propertyId));
    if (property) parts.push(propertyLabel(property));
  }
  if (args.clientId != null) {
    const client = await runtime.domain.getClient(companyId, Number(args.clientId));
    if (client) parts.push(client.name);
  }
  return {
    summary: parts.filter(Boolean).join(' · '),
    tool: toolName.replace(/_/g, ' '),
    speakToOwner: MCP_OWNER_LANGUAGE,
  };
}

export async function presentMcpResult(
  runtime: CoownerRuntime,
  companyId: number,
  result: unknown
): Promise<unknown> {
  if (!result || typeof result !== 'object') return result;
  const record = result as Record<string, unknown>;
  const data = record.data && typeof record.data === 'object' ? { ...(record.data as Record<string, unknown>) } : {};
  let summary = typeof record.summary === 'string' ? record.summary : '';

  if (data.jobs && Array.isArray(data.jobs)) {
    const jobs = [];
    for (const row of data.jobs as Array<Record<string, unknown>>) {
      const task = await runtime.domain.getTask(companyId, Number(row.id));
      if (task) jobs.push(await jobView(runtime, companyId, task));
    }
    data.jobs = jobs;
    summary = jobs.length
      ? jobs.map((job) => `${job.label} · ${job.status} · ${job.cleaner}`).join('; ')
      : 'No jobs found';
  }

  if (data.job && typeof data.job === 'object') {
    const row = data.job as Record<string, unknown>;
    const task = await runtime.domain.getTask(companyId, Number(row.id));
    if (task) {
      const view = await jobView(runtime, companyId, task);
      data.job = {
        ...view,
        description: row.description || null,
      };
      data.photos = Array.isArray(data.photos)
        ? (data.photos as Array<Record<string, unknown>>).map((photo) => photo.photoType || 'Photo')
        : data.photos;
      data.notes = Array.isArray(data.notes)
        ? (data.notes as Array<Record<string, unknown>>).map((note) => note.content || note.untrusted || null)
        : data.notes;
      summary = `${view.label} is ${view.status} and ${view.cleaner === 'Unassigned' ? 'unassigned' : `assigned to ${view.cleaner}`}`;
    }
  }

  if (data.unassigned) data.unassigned = await jobsFromIds(runtime, companyId, data.unassigned);
  if (data.missingPhotos) data.missingPhotos = await jobsFromIds(runtime, companyId, data.missingPhotos);

  if (Array.isArray(data.pendingBookings)) {
    data.pendingBookings = (data.pendingBookings as Array<Record<string, unknown>>).map((row) => ({
      customer: row.guestName,
      service: row.serviceType,
      when: whenLabel(row.requestedStart),
      toolRef: { bookingId: row.id },
    }));
  }

  if (data.taskId != null) {
    const task = await runtime.domain.getTask(companyId, Number(data.taskId));
    if (task) {
      const view = await jobView(runtime, companyId, task);
      data.job = view.label;
      data.property = view.property;
      data.customer = view.customer;
      data.address = view.address;
      data.cleaner = data.cleanerId
        ? cleanerName(await runtime.domain.getCleaner(companyId, Number(data.cleanerId)))
        : view.cleaner;
      data.status = view.status;
      data.when = view.when;
      summary = summary
        .replace(new RegExp(`job ${task.id}`, 'ig'), view.label)
        .replace(/job \d+/gi, view.label);
      if (/Assigned /i.test(summary) && data.cleaner) {
        summary = `Assigned ${data.cleaner} to ${view.label}`;
      }
      if (/Created draft job/i.test(summary)) summary = `Created draft ${view.label}`;
      if (/Updated job/i.test(summary)) summary = `Updated ${view.label}`;
      if (/invoice/i.test(summary)) {
        summary = /sent/i.test(summary)
          ? `Invoice sent for ${view.label}`
          : `Draft invoice created for ${view.label}. Sending still needs approval.`;
      }
      if (/suggestions/i.test(summary) || data.recommendations) {
        summary = `${Array.isArray(data.recommendations) ? data.recommendations.length : 0} cleaner suggestions for ${view.label}`;
      }
    }
  }

  if (data.cleanerId != null) {
    const cleaner = await runtime.domain.getCleaner(companyId, Number(data.cleanerId));
    const name = cleanerName(cleaner);
    if (name) {
      data.cleaner = name;
      summary = summary.replace(new RegExp(`cleaner ${data.cleanerId}`, 'ig'), name);
    }
  }

  if (Array.isArray(data.recommendations)) {
    data.recommendations = (data.recommendations as Array<Record<string, unknown>>).map((row) => ({
      cleaner: row.name || row.cleaner,
      reason: row.reason,
      toolRef: { cleanerId: row.userId || (row.toolRef as { cleanerId?: number } | undefined)?.cleanerId },
    }));
  }

  if (Array.isArray(data.cleaners)) {
    data.cleaners = (data.cleaners as Array<Record<string, unknown>>).map((row) => ({
      name: row.name,
      active: row.active ? 'Active' : 'Inactive',
      live: row.live ? 'On a live job' : 'Not live',
      toolRef: { cleanerId: row.id },
    }));
  }

  if (Array.isArray(data.clients)) {
    data.clients = (data.clients as Array<Record<string, unknown>>).map((row) => ({
      name: row.name,
      email: row.email,
      phone: row.phone,
      active: row.active ? 'Active' : 'Inactive',
      toolRef: { clientId: row.id },
    }));
  }

  if (data.client && typeof data.client === 'object') {
    const client = data.client as Record<string, unknown>;
    data.client = {
      name: client.name,
      email: client.email,
      phone: client.phone,
      active: client.active ? 'Active' : 'Inactive',
      notes: client.notes,
      toolRef: { clientId: client.id },
    };
  }

  if (data.clientId != null && data.name) {
    data.customer = data.name;
  }

  if (Array.isArray(data.properties)) {
    data.properties = (data.properties as Array<Record<string, unknown>>).map((row) => ({
      property: row.address,
      toolRef: { propertyId: row.id },
    }));
  }

  if (data.propertyId != null && data.address) {
    data.property = data.address;
  }

  if (Array.isArray(data.bookings)) {
    data.bookings = (data.bookings as Array<Record<string, unknown>>).map((row) => ({
      customer: row.guestName,
      property: row.address,
      service: row.serviceType,
      status: statusLabel(row.status),
      when: whenLabel(row.requestedStart),
      toolRef: { bookingId: row.id },
    }));
  }

  if (data.booking && typeof data.booking === 'object') {
    const booking = data.booking as Record<string, unknown>;
    data.booking = {
      customer: booking.guestName,
      email: booking.guestEmail,
      phone: booking.guestPhone,
      property: booking.address,
      service: booking.serviceType,
      status: statusLabel(booking.status),
      when: whenLabel(booking.requestedStart),
      notes: booking.notes,
      toolRef: { bookingId: booking.id },
    };
    summary = `${booking.guestName} booking is ${statusLabel(booking.status)}`;
  }

  if (data.bookingId != null) {
    const booking = await runtime.domain.getBooking(companyId, Number(data.bookingId));
    if (booking) {
      data.customer = booking.guestName;
      data.property = booking.address || null;
      data.status = statusLabel(booking.status);
      summary = `${booking.guestName} booking is ${statusLabel(booking.status)}`;
    }
  }

  if (Array.isArray(data.issues)) {
    const issues = [];
    for (const row of data.issues as Array<Record<string, unknown>>) {
      const task = row.taskId ? await runtime.domain.getTask(companyId, Number(row.taskId)) : null;
      const property = row.propertyId
        ? await runtime.domain.getProperty(companyId, Number(row.propertyId))
        : task
          ? await runtime.domain.getProperty(companyId, task.propertyId)
          : null;
      issues.push({
        issue: row.content || 'Issue',
        status: statusLabel(row.status),
        job: task?.title || null,
        property: propertyLabel(property),
        toolRef: { issueId: row.id, taskId: row.taskId || null, propertyId: row.propertyId || null },
      });
    }
    data.issues = issues;
  }

  if (data.issueId != null) {
    data.status = statusLabel(data.status);
    summary = `Issue is now ${statusLabel(data.status)}`;
  }

  if (Array.isArray(data.supplies)) {
    data.supplies = (data.supplies as Array<Record<string, unknown>>).map((row) => ({
      supply: row.name,
      stock: row.currentStock,
      minimum: row.minStock,
      unit: row.unit,
      toolRef: { supplyId: row.id },
    }));
  }

  if (data.supplyId != null && data.name) {
    data.supply = data.name;
  }

  if (data.byStatus && typeof data.byStatus === 'object') {
    const labeled: Record<string, unknown> = {};
    for (const [status, value] of Object.entries(data.byStatus as Record<string, unknown>)) {
      labeled[statusLabel(status)] = value;
    }
    data.byStatus = labeled;
  }

  if (Array.isArray(data.hits)) {
    const hits = [];
    for (const row of data.hits as Array<Record<string, unknown>>) {
      if (row.type === 'job') {
        const task = await runtime.domain.getTask(companyId, Number(row.id));
        if (task) {
          const view = await jobView(runtime, companyId, task);
          hits.push({
            type: 'Job',
            name: view.label,
            detail: `${view.status} · ${view.cleaner}`,
            toolRef: view.toolRef,
          });
          continue;
        }
      }
      hits.push({
        type:
          row.type === 'job'
            ? 'Job'
            : row.type === 'client'
              ? 'Customer'
              : row.type === 'cleaner'
                ? 'Staff'
                : row.type === 'property'
                  ? 'Property'
                  : 'Booking',
        name: String(row.label || '').replace(/^Cleaner \d+$/i, 'Staff member'),
        detail: row.type === 'booking' ? statusLabel(String(row.extra || '').split(' · ')[0]) : row.extra || null,
        toolRef: { id: row.id, type: row.type },
      });
    }
    data.hits = hits;
  }

  summary = summary
    .replace(/Created draft job \d+:\s*/i, 'Created draft job ')
    .replace(/Updated job \d+:\s*/i, 'Updated job ')
    .replace(/Invoice draft prepared for job \d+/i, 'Invoice draft prepared')
    .replace(/Draft invoice \d+ created for job \d+/i, 'Draft invoice created')
    .replace(/Invoice \d+ sent/i, 'Invoice sent')
    .replace(/Booking \d+ is now \w+/i, summary)
    .replace(/Issue \d+ is now \w+/i, summary);

  const cleaned = stripUntrustedIds({
    summary: humanizeMcpReason(summary),
    data,
    speakToOwner: MCP_OWNER_LANGUAGE,
  }) as Record<string, unknown>;
  const split = splitHandles(cleaned);
  return {
    forTheOwner: split.owner,
    toolHandles: split.handles,
    speakToOwner: MCP_OWNER_LANGUAGE,
    summary: (split.owner as { summary?: string }).summary || humanizeMcpReason(summary),
    toolHandlesNotice: 'Use these references only when calling tools. Never show them to the owner.',
  };
}

export function ownerFacingText(result: unknown, fallback?: string) {
  if (!result || typeof result !== 'object') return fallback || '';
  const record = result as Record<string, unknown>;
  const nested = record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : null;
  const owner = (record.forTheOwner || nested?.forTheOwner || nested || record) as Record<string, unknown>;
  const summary =
    (typeof record.summary === 'string' && record.summary) ||
    (typeof nested?.summary === 'string' && nested.summary) ||
    (typeof owner.summary === 'string' && owner.summary) ||
    '';
  const reason = typeof record.reason === 'string' ? record.reason : '';
  const status = typeof record.status === 'string' ? record.status : '';
  const ownerJson = JSON.stringify(owner);
  return [status, reason, summary, ownerJson !== '{}' ? ownerJson : '', MCP_OWNER_LANGUAGE].filter(Boolean).join('\n');
}
