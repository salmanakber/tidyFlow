import type { CoownerTool } from '../registry';
import { assignCleanerSchema, createTaskSchema, messageCleanerSchema } from './schemas';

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
];
