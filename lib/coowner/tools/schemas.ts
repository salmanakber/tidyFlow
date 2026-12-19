import { z } from 'zod';

export const emptySchema = z.object({}).strict();

export const listJobsSchema = z
  .object({
    from: z.string().optional(),
    to: z.string().optional(),
    status: z.string().optional(),
    cleanerId: z.number().int().positive().optional(),
  })
  .strict();

export const jobIdSchema = z
  .object({
    taskId: z.number().int().positive(),
  })
  .strict();

export const assignCleanerSchema = z
  .object({
    taskId: z.number().int().positive(),
    cleanerId: z.number().int().positive(),
  })
  .strict();

export const createTaskSchema = z
  .object({
    propertyId: z.number().int().positive(),
    title: z.string().min(1).max(200),
    description: z.string().max(4000).optional(),
    scheduledDate: z.string().optional(),
  })
  .strict();

export const messageCleanerSchema = z
  .object({
    cleanerId: z.number().int().positive(),
    message: z.string().min(1).max(2000),
    taskId: z.number().int().positive().optional(),
  })
  .strict();

export const invoiceDraftSchema = z
  .object({
    taskId: z.number().int().positive(),
    amount: z.number().positive().optional(),
  })
  .strict();

export const recordIdSchema = z
  .object({
    recordType: z.enum(['task', 'invoice', 'note']),
    recordId: z.number().int().positive(),
  })
  .strict();

export const querySchema = z
  .object({
    query: z.string().max(120).optional(),
  })
  .strict();

export const clientIdSchema = z
  .object({
    clientId: z.number().int().positive(),
  })
  .strict();

export const bookingIdSchema = z
  .object({
    bookingId: z.number().int().positive(),
  })
  .strict();

export const listBookingsSchema = z
  .object({
    status: z.string().max(40).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  })
  .strict();

export const searchSchema = z
  .object({
    query: z.string().min(2).max(120),
  })
  .strict();
