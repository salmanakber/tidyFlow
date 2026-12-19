import type { CoownerTool } from '../registry';
import { invoiceDraftSchema, recordIdSchema } from './schemas';
import { z } from 'zod';

const proposeOnly = (summary: string) => async (): Promise<{
  summary: string;
  data: { proposed: true; executed: false };
  dataUsed: [];
}> => ({
  summary,
  data: { proposed: true, executed: false },
  dataUsed: [],
});

export const highRiskTools: CoownerTool[] = [
  {
    name: 'draft_invoice',
    description: 'Prepare an invoice draft for owner review. Does not send it.',
    schema: invoiceDraftSchema,
    capability: 'invoicing.draft',
    risk: 'medium',
    reversible: false,
    proposeOnly: false,
    execute: async (ctx, args) => {
      const task = await ctx.runtime.domain.getTask(ctx.actor.companyId, Number(args.taskId));
      if (!task) throw new Error('Job not found in this company');
      return {
        summary: `Invoice draft prepared for job ${task.id}. Sending still needs approval.`,
        data: { taskId: task.id, proposed: true, sent: false, amount: args.amount ?? null },
        dataUsed: [{ type: 'task', id: task.id }],
      };
    },
  },
  {
    name: 'send_invoice',
    description: 'Propose sending an invoice. Never sends in v1 without approval, and v1 stays propose-only.',
    schema: invoiceDraftSchema,
    capability: 'invoicing.send',
    risk: 'high',
    reversible: false,
    proposeOnly: true,
    execute: proposeOnly('Invoice send proposed. Waiting for your approval. Nothing was sent.'),
  },
  {
    name: 'issue_refund',
    description: 'Propose a refund. Propose-only in v1.',
    schema: z.object({ invoiceId: z.number().int().positive(), amount: z.number().positive() }).strict(),
    capability: 'invoicing.send',
    risk: 'high',
    reversible: false,
    proposeOnly: true,
    execute: proposeOnly('Refund proposed. No money moved.'),
  },
  {
    name: 'change_payroll',
    description: 'Propose a payroll change. Propose-only in v1.',
    schema: z.object({ payrollId: z.number().int().positive(), note: z.string().max(500).optional() }).strict(),
    capability: 'payroll.write',
    risk: 'high',
    reversible: false,
    proposeOnly: true,
    execute: proposeOnly('Payroll change proposed. Nothing was updated.'),
  },
  {
    name: 'delete_record',
    description: 'Propose deleting a record. Propose-only in v1.',
    schema: recordIdSchema,
    capability: 'records.delete',
    risk: 'high',
    reversible: false,
    proposeOnly: true,
    execute: proposeOnly('Delete proposed. Nothing was deleted.'),
  },
  {
    name: 'change_pricing',
    description: 'Propose a pricing change. Propose-only in v1.',
    schema: z.object({ note: z.string().min(1).max(500) }).strict(),
    capability: 'pricing.write',
    risk: 'high',
    reversible: false,
    proposeOnly: true,
    execute: proposeOnly('Pricing change proposed. Nothing was updated.'),
  },
];
