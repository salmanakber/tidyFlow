import type { CoownerTool } from '../registry';
import { invoiceDraftSchema, invoiceSendSchema } from './schemas';

export const invoiceTools: CoownerTool[] = [
  {
    name: 'create_invoice',
    description: 'Create a draft client invoice for a completed job. Does not send it.',
    schema: invoiceDraftSchema,
    capability: 'invoicing.draft',
    risk: 'medium',
    reversible: false,
    execute: async (ctx, args) => {
      const task = await ctx.runtime.domain.getTask(ctx.actor.companyId, Number(args.taskId));
      if (!task) throw new Error('Job not found in this company');
      const invoice = await ctx.runtime.domain.createInvoiceDraft(ctx.actor.companyId, {
        taskId: task.id,
        amount: args.amount != null ? Number(args.amount) : undefined,
        createdById: ctx.actor.userId,
      });
      return {
        summary: `Draft invoice ${invoice.id} created for job ${task.id}. Sending still needs approval.`,
        data: { invoiceId: invoice.id, taskId: task.id, status: invoice.status, sent: false },
        dataUsed: [
          { type: 'task', id: task.id },
          { type: 'invoice', id: invoice.id },
        ],
      };
    },
  },
  {
    name: 'send_client_invoice',
    description: 'Send a client invoice. Always needs approval inside TidyFlow before anything is sent.',
    schema: invoiceSendSchema,
    capability: 'invoicing.send',
    risk: 'high',
    reversible: false,
    execute: async (ctx, args) => {
      let invoiceId = args.invoiceId != null ? Number(args.invoiceId) : 0;
      if (!invoiceId && args.taskId) {
        const existing = await ctx.runtime.domain.findInvoiceForTask(ctx.actor.companyId, Number(args.taskId));
        if (!existing) throw new Error('Invoice not found in this company');
        invoiceId = existing.id;
      }
      const invoice = await ctx.runtime.domain.sendInvoice(ctx.actor.companyId, invoiceId);
      return {
        summary: `Invoice ${invoice.id} sent`,
        data: { invoiceId: invoice.id, status: invoice.status, sent: invoice.status === 'sent' || invoice.status === 'paid' },
        dataUsed: [{ type: 'invoice', id: invoice.id }],
      };
    },
  },
];
