import { sanitizeUntrustedRecord, wrapUntrustedData } from '../untrusted';
import type { CoownerRuntime } from '../runtime';
import type { CoownerActor, ToolResult } from '../types';
import {
  bookingIdSchema,
  clientIdSchema,
  emptySchema,
  jobIdSchema,
  listBookingsSchema,
  listJobsSchema,
  querySchema,
  searchSchema,
} from './schemas';
import type { CoownerTool } from '../registry';
import { getCompanyTimezone } from '../company-settings';
import { companyLocalClock } from '../time';

function startOfDay(d = new Date()): Date {
  const next = new Date(d);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfDay(d = new Date()): Date {
  const next = new Date(d);
  next.setHours(23, 59, 59, 999);
  return next;
}

function cleanerName(c: { firstName?: string | null; lastName?: string | null; email?: string | null; id: number }) {
  return [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || `Cleaner ${c.id}`;
}

export const readTools: CoownerTool[] = [
  {
    name: 'get_todays_overview',
    description: 'Compact counts for today: jobs, completed, late, unassigned.',
    schema: emptySchema,
    capability: 'jobs.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx) => {
      const tasks = await ctx.runtime.domain.listTasks(ctx.actor.companyId, {
        from: startOfDay(),
        to: endOfDay(),
      });
      const completed = tasks.filter((t) => ['COMPLETED', 'APPROVED', 'ARCHIVED'].includes(t.status)).length;
      const unassigned = tasks.filter((t) => !t.assignedUserId).length;
      const late = tasks.filter((t) => {
        if (!t.scheduledDate) return false;
        if (['COMPLETED', 'APPROVED', 'ARCHIVED'].includes(t.status)) return false;
        return new Date(t.scheduledDate).getTime() < Date.now() - 30 * 60 * 1000;
      }).length;
      return {
        summary: `${completed} of ${tasks.length} jobs done today, ${late} late, ${unassigned} unassigned`,
        data: { jobsToday: tasks.length, completed, late, unassigned },
        dataUsed: [{ type: 'tasks', query: 'today' }],
      };
    },
  },
  {
    name: 'list_jobs',
    description: 'List jobs with optional date range, status and cleaner filters. Status may be a job status such as PLANNED or IN_PROGRESS, or pending for jobs that are still open.',
    schema: listJobsSchema,
    capability: 'jobs.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const tasks = await ctx.runtime.domain.listTasks(ctx.actor.companyId, {
        from: args.from ? new Date(String(args.from)) : undefined,
        to: args.to ? new Date(String(args.to)) : undefined,
        status: args.status ? String(args.status) : undefined,
        cleanerId: args.cleanerId ? Number(args.cleanerId) : undefined,
      });
      const compact = tasks.slice(0, 50).map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        scheduledDate: t.scheduledDate,
        assignedUserId: t.assignedUserId,
        propertyId: t.propertyId,
      }));
      return {
        summary: `${compact.length} jobs`,
        data: { jobs: compact },
        dataUsed: compact.map((t) => ({ type: 'task', id: t.id })),
      };
    },
  },
  {
    name: 'get_job_details',
    description: 'Job details, photos count and wrapped untrusted notes.',
    schema: jobIdSchema,
    capability: 'jobs.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const taskId = Number(args.taskId);
      const task = await ctx.runtime.domain.getTask(ctx.actor.companyId, taskId);
      if (!task) {
        throw new Error('Job not found in this company');
      }
      const [notes, photos, property] = await Promise.all([
        ctx.runtime.domain.listNotesForTask(ctx.actor.companyId, taskId),
        ctx.runtime.domain.listPhotosForTask(ctx.actor.companyId, taskId),
        ctx.runtime.domain.getProperty(ctx.actor.companyId, task.propertyId),
      ]);
      const wrappedNotes = notes.map((note) =>
        sanitizeUntrustedRecord(note, ['content'], 'job_note', note.id)
      );
      return {
        summary: `${task.title} is ${task.status}; ${photos.length} photos; ${notes.length} notes`,
        data: {
          job: {
            id: task.id,
            title: task.title,
            status: task.status,
            scheduledDate: task.scheduledDate,
            assignedUserId: task.assignedUserId,
            description: task.description
              ? wrapUntrustedData('job_description', task.id, task.description)
              : null,
            propertyAddress: property?.address || null,
          },
          photos: photos.map((p) => ({ id: p.id, photoType: p.photoType })),
          notes: wrappedNotes,
        },
        dataUsed: [
          { type: 'task', id: task.id },
          ...notes.map((n) => ({ type: 'note', id: n.id })),
          ...photos.map((p) => ({ type: 'photo', id: p.id })),
        ],
      };
    },
  },
  {
    name: 'list_cleaners_and_status',
    description: 'Cleaners in this company and whether they currently have a live GPS ping.',
    schema: emptySchema,
    capability: 'cleaners.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx) => {
      const [cleaners, locations] = await Promise.all([
        ctx.runtime.domain.listCleaners(ctx.actor.companyId),
        ctx.runtime.domain.listCleanerLocations(ctx.actor.companyId),
      ]);
      const live = new Set(locations.map((l) => l.userId));
      const rows = cleaners.map((c) => ({
        id: c.id,
        name: cleanerName(c),
        active: c.isActive,
        live: live.has(c.id),
      }));
      return {
        summary: `${rows.length} cleaners, ${live.size} live`,
        data: { cleaners: rows },
        dataUsed: [{ type: 'cleaners', query: 'company' }],
      };
    },
  },
  {
    name: 'get_revenue_summary',
    description: 'Invoice totals by status for this company.',
    schema: emptySchema,
    capability: 'reports.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx) => {
      const invoices = await ctx.runtime.domain.listInvoices(ctx.actor.companyId);
      const byStatus: Record<string, { count: number; total: number }> = {};
      for (const invoice of invoices) {
        const bucket = byStatus[invoice.status] || { count: 0, total: 0 };
        bucket.count += 1;
        bucket.total += Number(invoice.totalAmount || 0);
        byStatus[invoice.status] = bucket;
      }
      return {
        summary: `${invoices.length} invoices`,
        data: { invoices: invoices.length, byStatus },
        dataUsed: [{ type: 'invoices', query: 'company' }],
      };
    },
  },
  {
    name: 'list_supplies',
    description: 'List this company’s supplies with id, name, current stock and minimum stock.',
    schema: emptySchema,
    capability: 'supplies.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx) => {
      const supplies = await ctx.runtime.domain.listSupplies(ctx.actor.companyId);
      return {
        summary: `${supplies.length} supplies, ${supplies.filter((item) => item.currentStock <= item.minStock).length} at or below minimum`,
        data: {
          supplies: supplies.slice(0, 40).map((item) => ({
            id: item.id,
            name: item.name,
            unit: item.unit,
            currentStock: item.currentStock,
            minStock: item.minStock,
          })),
        },
        dataUsed: [{ type: 'supplies', query: 'company' }],
      };
    },
  },
  {
    name: 'list_open_issues',
    description: 'Delayed jobs, missing photos, unassigned jobs, open issues and low supplies.',
    schema: emptySchema,
    capability: 'issues.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx) => {
      const [tasks, issues, supplies] = await Promise.all([
        ctx.runtime.domain.listTasks(ctx.actor.companyId, { from: startOfDay(), to: endOfDay() }),
        ctx.runtime.domain.listOpenIssues(ctx.actor.companyId),
        ctx.runtime.domain.getSupplyAlerts(ctx.actor.companyId),
      ]);
      const unassigned = tasks.filter((t) => !t.assignedUserId).map((t) => t.id);
      const missingPhotos: number[] = [];
      for (const task of tasks.filter((t) => ['SUBMITTED', 'COMPLETED', 'QA_REVIEW'].includes(t.status))) {
        const photos = await ctx.runtime.domain.listPhotosForTask(ctx.actor.companyId, task.id);
        if (!photos.length) missingPhotos.push(task.id);
      }
      const wrappedIssues = issues.map((note) =>
        sanitizeUntrustedRecord(note, ['content'], 'issue', note.id)
      );
      return {
        summary: `${unassigned.length} unassigned, ${missingPhotos.length} missing photos, ${issues.length} issues, ${supplies.length} supply alerts`,
        data: {
          unassigned,
          missingPhotos,
          issues: wrappedIssues,
          supplies,
        },
        dataUsed: [
          { type: 'tasks', query: 'today' },
          { type: 'issues', query: 'open' },
          { type: 'supplies', query: 'forecast' },
        ],
      };
    },
  },
  {
    name: 'get_business_summary',
    description: 'Read the cached daily briefing. Does not regenerate it.',
    schema: emptySchema,
    capability: 'reports.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx) => {
      const timezone = await getCompanyTimezone(ctx.actor.companyId);
      const date = companyLocalClock(timezone).dateKey;
      const briefing = await ctx.runtime.getBriefing(ctx.actor.companyId, date);
      if (!briefing) {
        return {
          summary: 'No cached briefing for today yet',
          data: { date, briefing: null },
          dataUsed: [{ type: 'briefing', query: date }],
        };
      }
      return {
        summary: briefing.narrative || 'Cached daily briefing',
        data: { date, summary: briefing.summary, narrative: briefing.narrative },
        dataUsed: [{ type: 'briefing', query: date }],
      };
    },
  },
  {
    name: 'list_clients',
    description: 'List customers for this company. Optional name, email or phone search.',
    schema: querySchema,
    capability: 'clients.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const clients = await ctx.runtime.domain.listClients(
        ctx.actor.companyId,
        args.query ? String(args.query) : undefined
      );
      const compact = clients.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email || null,
        phone: row.phone || null,
        active: row.isActive,
      }));
      return {
        summary: `${compact.length} customers`,
        data: { clients: compact },
        dataUsed: compact.map((row) => ({ type: 'client', id: row.id })),
      };
    },
  },
  {
    name: 'get_client_details',
    description: 'One customer with wrapped untrusted notes. Company scoped.',
    schema: clientIdSchema,
    capability: 'clients.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const client = await ctx.runtime.domain.getClient(ctx.actor.companyId, Number(args.clientId));
      if (!client) throw new Error('Customer not found in this company');
      return {
        summary: `${client.name}${client.isActive ? '' : ' (inactive)'}`,
        data: {
          client: {
            id: client.id,
            name: client.name,
            email: client.email || null,
            phone: client.phone || null,
            active: client.isActive,
            notes: client.notes ? wrapUntrustedData('client_note', client.id, client.notes) : null,
          },
        },
        dataUsed: [{ type: 'client', id: client.id }],
      };
    },
  },
  {
    name: 'list_booking_requests',
    description: 'Live booking requests from the public booking page. Optional status and date range.',
    schema: listBookingsSchema,
    capability: 'bookings.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const bookings = await ctx.runtime.domain.listBookings(ctx.actor.companyId, {
        status: args.status ? String(args.status) : undefined,
        from: args.from ? new Date(String(args.from)) : undefined,
        to: args.to ? new Date(String(args.to)) : undefined,
      });
      const compact = bookings.map((row) => ({
        id: row.id,
        guestName: row.guestName,
        status: row.status,
        serviceType: row.serviceType || null,
        requestedStart: row.requestedStart,
        address: row.address || null,
        clientId: row.clientId || null,
        taskId: row.taskId || null,
      }));
      return {
        summary: `${compact.length} booking requests`,
        data: { bookings: compact },
        dataUsed: compact.map((row) => ({ type: 'booking', id: row.id })),
      };
    },
  },
  {
    name: 'get_booking_details',
    description: 'One live booking request with wrapped untrusted guest notes.',
    schema: bookingIdSchema,
    capability: 'bookings.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const booking = await ctx.runtime.domain.getBooking(ctx.actor.companyId, Number(args.bookingId));
      if (!booking) throw new Error('Booking not found in this company');
      return {
        summary: `${booking.guestName} booking is ${booking.status}`,
        data: {
          booking: {
            id: booking.id,
            guestName: booking.guestName,
            guestEmail: booking.guestEmail || null,
            guestPhone: booking.guestPhone || null,
            status: booking.status,
            serviceType: booking.serviceType || null,
            address: booking.address || null,
            requestedStart: booking.requestedStart,
            requestedEnd: booking.requestedEnd || null,
            clientId: booking.clientId || null,
            propertyId: booking.propertyId || null,
            taskId: booking.taskId || null,
            notes: booking.notes ? wrapUntrustedData('booking_note', booking.id, booking.notes) : null,
          },
        },
        dataUsed: [{ type: 'booking', id: booking.id }],
      };
    },
  },
  {
    name: 'list_properties',
    description: 'Properties in this company. Optional address or customer search.',
    schema: querySchema,
    capability: 'jobs.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const properties = await ctx.runtime.domain.listProperties(
        ctx.actor.companyId,
        args.query ? String(args.query) : undefined
      );
      return {
        summary: `${properties.length} properties`,
        data: { properties: properties.map((row) => ({ id: row.id, address: row.address })) },
        dataUsed: properties.map((row) => ({ type: 'property', id: row.id })),
      };
    },
  },
  {
    name: 'search_workspace',
    description: 'Search customers, live bookings, jobs, properties and cleaners in this company.',
    schema: searchSchema,
    capability: 'jobs.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const hits = await ctx.runtime.domain.searchWorkspace(ctx.actor.companyId, String(args.query));
      return {
        summary: `${hits.length} matches`,
        data: { hits },
        dataUsed: hits.map((hit) => ({ type: hit.type, id: hit.id })),
      };
    },
  },
  {
    name: 'get_workspace_snapshot',
    description: 'Compact company snapshot: today’s jobs, customers, pending live bookings, issues.',
    schema: emptySchema,
    capability: 'reports.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx) => {
      const [tasks, clients, bookings, issues] = await Promise.all([
        ctx.runtime.domain.listTasks(ctx.actor.companyId, { from: startOfDay(), to: endOfDay() }),
        ctx.runtime.domain.listClients(ctx.actor.companyId),
        ctx.runtime.domain.listBookings(ctx.actor.companyId, { status: 'pending' }),
        ctx.runtime.domain.listOpenIssues(ctx.actor.companyId),
      ]);
      return {
        summary: `${tasks.length} jobs today, ${clients.length} customers, ${bookings.length} pending bookings, ${issues.length} open issues`,
        data: {
          jobsToday: tasks.length,
          unassigned: tasks.filter((task) => !task.assignedUserId).length,
          customers: clients.length,
          pendingBookings: bookings.slice(0, 8).map((row) => ({
            id: row.id,
            guestName: row.guestName,
            requestedStart: row.requestedStart,
            serviceType: row.serviceType || null,
          })),
          openIssues: issues.length,
        },
        dataUsed: [
          { type: 'tasks', query: 'today' },
          { type: 'clients', query: 'company' },
          { type: 'bookings', query: 'pending' },
        ],
      };
    },
  },
  {
    name: 'recommend_cleaners',
    description: 'Suggest cleaners for a job. Does not assign anyone.',
    schema: jobIdSchema,
    capability: 'cleaners.read',
    risk: 'read',
    reversible: false,
    execute: async (ctx, args) => {
      const task = await ctx.runtime.domain.getTask(ctx.actor.companyId, Number(args.taskId));
      if (!task) throw new Error('Job not found in this company');
      const recs = await ctx.runtime.domain.recommendCleaners(ctx.actor.companyId, task.id);
      return {
        summary: `${recs.length} cleaner suggestions for job ${task.id}`,
        data: { taskId: task.id, recommendations: recs.slice(0, 5) },
        dataUsed: [{ type: 'task', id: task.id }],
      };
    },
  },
];

export type ToolContext = {
  runtime: CoownerRuntime;
  actor: CoownerActor;
};
