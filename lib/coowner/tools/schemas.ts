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

export const invoiceSendSchema = z
  .object({
    invoiceId: z.number().int().positive().optional(),
    taskId: z.number().int().positive().optional(),
  })
  .strict()
  .refine((value) => Boolean(value.invoiceId || value.taskId), {
    message: 'invoiceId or taskId is required',
  });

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

export const supplyUpdateSchema = z
  .object({
    supplyId: z.number().int().positive(),
    name: z.string().min(1).max(120).optional(),
    currentStock: z.number().int().min(0).max(1000000).optional(),
    minStock: z.number().int().min(0).max(1000000).optional(),
  })
  .strict();

export const jobUpdateSchema = z
  .object({
    taskId: z.number().int().positive(),
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(4000).optional(),
    status: z.string().max(40).optional(),
    scheduledDate: z.string().max(40).nullable().optional(),
  })
  .strict();

export const clientUpdateSchema = z
  .object({
    clientId: z.number().int().positive(),
    name: z.string().min(1).max(160).optional(),
    email: z.string().max(160).nullable().optional(),
    phone: z.string().max(40).nullable().optional(),
    notes: z.string().max(4000).nullable().optional(),
  })
  .strict();

export const bookingUpdateSchema = z
  .object({
    bookingId: z.number().int().positive(),
    status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
    notes: z.string().max(4000).nullable().optional(),
  })
  .strict();

export const propertyUpdateSchema = z
  .object({
    propertyId: z.number().int().positive(),
    address: z.string().min(1).max(240).optional(),
    postcode: z.string().max(20).nullable().optional(),
    notes: z.string().max(4000).nullable().optional(),
    clientName: z.string().max(160).nullable().optional(),
    clientEmail: z.string().max(160).nullable().optional(),
    clientPhone: z.string().max(40).nullable().optional(),
  })
  .strict();

export const issueUpdateSchema = z
  .object({
    issueId: z.number().int().positive(),
    status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']),
  })
  .strict();

export const searchSchema = z
  .object({
    query: z.string().min(2).max(120),
  })
  .strict();
