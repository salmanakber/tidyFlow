import type { CoownerTool } from '../registry';
import {
  assignCleanerSchema,
  bookingUpdateSchema,
  clientUpdateSchema,
  createTaskSchema,
  issueUpdateSchema,
  jobUpdateSchema,
  propertyUpdateSchema,
  messageCleanerSchema,
  supplyUpdateSchema,
} from './schemas';

export const writeTools: CoownerTool[] = [
  {
    name: 'assign_cleaner',
    description: 'Assign a cleaner to a job in this company.',
    schema: assignCleanerSchema,
    capability: 'scheduling.assign',
    risk: 'low',
    reversible: true,
    execute: async (ctx, args) => {
      const taskId = Number(args.taskId);
      const cleanerId = Number(args.cleanerId);
      const task = await ctx.runtime.domain.getTask(ctx.actor.companyId, taskId);
      if (!task) throw new Error('Job not found in this company');
      const cleaner = await ctx.runtime.domain.getCleaner(ctx.actor.companyId, cleanerId);
      if (!cleaner || !cleaner.isActive) throw new Error('Cleaner not found in this company');
      const recs = await ctx.runtime.domain.recommendCleaners(ctx.actor.companyId, taskId);
      const result = await ctx.runtime.domain.assignCleaner(ctx.actor.companyId, taskId, cleanerId);
      return {
        summary: `Assigned ${[cleaner.firstName, cleaner.lastName].filter(Boolean).join(' ') || cleaner.email} to job ${taskId}`,
        data: { taskId, cleanerId, recommendations: recs.slice(0, 3) },
        dataUsed: [
          { type: 'task', id: taskId },
          { type: 'cleaner', id: cleanerId },
        ],
        undoPayload: { taskId, previousCleanerId: result.previousCleanerId },
      };
    },
  },
  {
    name: 'create_task',
    description: 'Create a draft job on a property in this company.',
    schema: createTaskSchema,
    capability: 'tasks.write',
    risk: 'low',
    reversible: true,
    execute: async (ctx, args) => {
      const property = await ctx.runtime.domain.getProperty(ctx.actor.companyId, Number(args.propertyId));
      if (!property) throw new Error('Property not found in this company');
      const task = await ctx.runtime.domain.createTask(ctx.actor.companyId, {
        propertyId: property.id,
        title: String(args.title),
        description: args.description ? String(args.description) : undefined,
        scheduledDate: args.scheduledDate ? String(args.scheduledDate) : null,
      });
      return {
        summary: `Created draft job ${task.id}: ${task.title}`,
        data: { taskId: task.id, title: task.title, propertyId: task.propertyId },
        dataUsed: [{ type: 'property', id: property.id }],
        undoPayload: { taskId: task.id },
      };
    },
  },
  {
    name: 'send_message_to_cleaner',
    description: 'Message a cleaner in this company, optionally on a job thread.',
    schema: messageCleanerSchema,
    capability: 'messaging.cleaners',
    risk: 'medium',
    reversible: false,
    execute: async (ctx, args) => {
      const cleaner = await ctx.runtime.domain.getCleaner(ctx.actor.companyId, Number(args.cleanerId));
      if (!cleaner) throw new Error('Cleaner not found in this company');
      if (args.taskId) {
        const task = await ctx.runtime.domain.getTask(ctx.actor.companyId, Number(args.taskId));
        if (!task) throw new Error('Job not found in this company');
      }
      const delivered = await ctx.runtime.domain.messageCleaner(ctx.actor.companyId, {
        cleanerId: cleaner.id,
        message: String(args.message),
        taskId: args.taskId ? Number(args.taskId) : undefined,
        senderId: ctx.actor.userId,
        senderRole: ctx.actor.role,
        senderName: 'AI Workforce',
      });
      return {
        summary: delivered.delivered ? `Messaged cleaner ${cleaner.id}` : 'Message could not be delivered',
        data: { cleanerId: cleaner.id, delivered: delivered.delivered },
        dataUsed: [{ type: 'cleaner', id: cleaner.id }],
      };
    },
  },
  {
    name: 'update_supply',
    description: 'Update a supply in this company: stock quantity, minimum stock, or name.',
    schema: supplyUpdateSchema,
    capability: 'supplies.write',
    risk: 'low',
    reversible: true,
    execute: async (ctx, args) => {
      const supplies = await ctx.runtime.domain.listSupplies(ctx.actor.companyId);
      const current = supplies.find((item) => item.id === Number(args.supplyId));
      if (!current) throw new Error('Supply not found in this company');
      const updated = await ctx.runtime.domain.updateSupply(ctx.actor.companyId, current.id, {
        name: args.name ? String(args.name) : undefined,
        currentStock: args.currentStock == null ? undefined : Number(args.currentStock),
        minStock: args.minStock == null ? undefined : Number(args.minStock),
      });
      return {
        summary: `${updated.name} is now ${updated.currentStock} ${updated.unit}`,
        data: { supplyId: updated.id, name: updated.name, currentStock: updated.currentStock, minStock: updated.minStock },
        dataUsed: [{ type: 'supply', id: updated.id }],
        undoPayload: {
          supplyId: current.id,
          previousStock: current.currentStock,
          previousMinStock: current.minStock,
          previousName: current.name,
        },
      };
    },
  },
  {
    name: 'update_job',
    description: 'Update a job in this company: title, description, schedule or status.',
    schema: jobUpdateSchema,
    capability: 'jobs.write',
    risk: 'low',
    reversible: true,
    execute: async (ctx, args) => {
      const task = await ctx.runtime.domain.getTask(ctx.actor.companyId, Number(args.taskId));
      if (!task) throw new Error('Job not found in this company');
      const updated = await ctx.runtime.domain.updateTask(ctx.actor.companyId, task.id, {
        title: args.title ? String(args.title) : undefined,
        description: args.description == null ? undefined : String(args.description),
        status: args.status ? String(args.status) : undefined,
        scheduledDate: args.scheduledDate === undefined ? undefined : (args.scheduledDate as string | null),
      });
      return {
        summary: `Updated job ${updated.id}: ${updated.title}`,
        data: { taskId: updated.id, title: updated.title, status: updated.status },
        dataUsed: [{ type: 'task', id: updated.id }],
        undoPayload: {
          taskId: task.id,
          title: task.title,
          description: task.description || null,
          status: task.status,
          scheduledDate: task.scheduledDate || null,
        },
      };
    },
  },
  {
    name: 'update_client',
    description: 'Update a customer in this company: name, email, phone or notes.',
    schema: clientUpdateSchema,
    capability: 'clients.write',
    risk: 'low',
    reversible: true,
    execute: async (ctx, args) => {
      const client = await ctx.runtime.domain.getClient(ctx.actor.companyId, Number(args.clientId));
      if (!client) throw new Error('Customer not found in this company');
      const updated = await ctx.runtime.domain.updateClient(ctx.actor.companyId, client.id, {
        name: args.name ? String(args.name) : undefined,
        email: args.email === undefined ? undefined : (args.email as string | null),
        phone: args.phone === undefined ? undefined : (args.phone as string | null),
        notes: args.notes === undefined ? undefined : (args.notes as string | null),
      });
      return {
        summary: `Updated customer ${updated.name}`,
        data: { clientId: updated.id, name: updated.name },
        dataUsed: [{ type: 'client', id: updated.id }],
        undoPayload: { clientId: client.id, name: client.name, email: client.email || null, phone: client.phone || null, notes: client.notes || null },
      };
    },
  },
  {
    name: 'update_booking',
    description: 'Update a live booking in this company: status or notes.',
    schema: bookingUpdateSchema,
    capability: 'bookings.write',
    risk: 'medium',
    reversible: true,
    execute: async (ctx, args) => {
      const booking = await ctx.runtime.domain.getBooking(ctx.actor.companyId, Number(args.bookingId));
      if (!booking) throw new Error('Booking not found in this company');
      const updated = await ctx.runtime.domain.updateBooking(ctx.actor.companyId, booking.id, {
        status: args.status ? String(args.status) : undefined,
        notes: args.notes === undefined ? undefined : (args.notes as string | null),
      });
      return {
        summary: `Booking ${updated.id} is now ${updated.status}`,
        data: { bookingId: updated.id, status: updated.status },
        dataUsed: [{ type: 'booking', id: updated.id }],
        undoPayload: { bookingId: booking.id, status: booking.status, notes: booking.notes || null },
      };
    },
  },
  {
    name: 'update_issue',
    description: 'Update an open issue in this company.',
    schema: issueUpdateSchema,
    capability: 'issues.write',
    risk: 'low',
    reversible: true,
    execute: async (ctx, args) => {
      const updated = await ctx.runtime.domain.updateIssue(ctx.actor.companyId, Number(args.issueId), {
        status: String(args.status),
      });
      return {
        summary: `Issue ${updated.id} is now ${updated.status}`,
        data: { issueId: updated.id, status: updated.status },
        dataUsed: [{ type: 'issue', id: updated.id }],
        undoPayload: { issueId: updated.id },
      };
    },
  },
  {
    name: 'update_property',
    description: 'Update a property in this company: address, postcode, notes, or site contact.',
    schema: propertyUpdateSchema,
    capability: 'properties.write',
    risk: 'low',
    reversible: true,
    execute: async (ctx, args) => {
      const property = await ctx.runtime.domain.getProperty(ctx.actor.companyId, Number(args.propertyId));
      if (!property) throw new Error('Property not found in this company');
      const updated = await ctx.runtime.domain.updateProperty(ctx.actor.companyId, property.id, {
        address: args.address ? String(args.address) : undefined,
        postcode: args.postcode === undefined ? undefined : (args.postcode as string | null),
        notes: args.notes === undefined ? undefined : (args.notes as string | null),
        clientName: args.clientName === undefined ? undefined : (args.clientName as string | null),
        clientEmail: args.clientEmail === undefined ? undefined : (args.clientEmail as string | null),
        clientPhone: args.clientPhone === undefined ? undefined : (args.clientPhone as string | null),
      });
      return {
        summary: `Updated property ${updated.address}`,
        data: { propertyId: updated.id, address: updated.address },
        dataUsed: [{ type: 'property', id: updated.id }],
        undoPayload: {
          propertyId: property.id,
          address: property.address,
          postcode: property.postcode || null,
          notes: property.notes || null,
          clientName: property.clientName || null,
          clientEmail: property.clientEmail || null,
          clientPhone: property.clientPhone || null,
        },
      };
    },
  },
];
