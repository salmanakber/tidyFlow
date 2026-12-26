import prisma from '@/lib/prisma';
import {
  assertInvoiceRate,
  buildLineItemsFromTask,
  calcInvoiceTotalsForCompany,
  generateClientInvoicePDF,
  generateInvoiceNumber,
  resolveInvoiceRate,
} from '@/lib/client-invoice';
import { getCompanyCurrency } from '@/lib/company-config';
import { sendEmail } from '@/lib/email';
import { maybeAutoSyncInvoice } from '@/lib/quickbooks';
import { requireCompanyId } from '@/lib/coowner/scope';
import type { DomainInvoice } from '@/lib/coowner/runtime';

const COMPLETED_STATUSES = ['SUBMITTED', 'QA_REVIEW', 'APPROVED', 'COMPLETED', 'ARCHIVED'];

function asInvoice(row: {
  id: number;
  companyId: number;
  status: string;
  totalAmount: unknown;
  taskId: number | null;
}): DomainInvoice {
  return {
    id: row.id,
    companyId: row.companyId,
    status: row.status,
    totalAmount: Number(row.totalAmount),
    taskId: row.taskId,
  };
}

export async function createCompanyInvoiceDraft(
  companyId: number,
  input: { taskId: number; amount?: number; createdById: number }
): Promise<DomainInvoice> {
  const scoped = requireCompanyId(companyId);
  const existing = await prisma.clientInvoice.findFirst({
    where: {
      companyId: scoped,
      status: { not: 'void' },
      OR: [{ taskId: input.taskId }, { invoiceTasks: { some: { taskId: input.taskId } } }],
    },
  });
  if (existing) return asInvoice(existing);

  const task = await prisma.task.findFirst({
    where: { id: input.taskId, companyId: scoped },
    include: { property: true, company: { select: { name: true } } },
  });
  if (!task) throw new Error('Job not found in this company');
  if (!COMPLETED_STATUSES.includes(task.status)) {
    throw new Error('Invoice can only be created for completed or approved jobs');
  }

  const resolvedRate = resolveInvoiceRate(task, task.property, input.amount);
  assertInvoiceRate(resolvedRate);
  const lineItems = await buildLineItemsFromTask(task.id, {
    useAI: false,
    companyId: scoped,
    customAmount: input.amount,
  });
  const totals = await calcInvoiceTotalsForCompany(scoped, lineItems);
  const currency = await getCompanyCurrency(scoped);
  const invoiceNumber = await generateInvoiceNumber(scoped);
  const invoice = await prisma.clientInvoice.create({
    data: {
      companyId: scoped,
      taskId: task.id,
      propertyId: task.propertyId,
      invoiceNumber,
      clientName: task.property.clientName || 'Client',
      clientEmail: task.property.clientEmail || null,
      clientPhone: task.property.clientPhone || null,
      clientAddress: task.property.address,
      lineItems: JSON.stringify(lineItems),
      subtotal: totals.subtotal,
      taxRate: totals.taxRate,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      currency,
      dueDate: new Date(Date.now() + 14 * 86400000),
      createdById: input.createdById,
      status: 'draft',
      invoiceTasks: { create: [{ taskId: task.id }] },
    },
    include: { company: { select: { name: true } }, task: { select: { title: true } } },
  });

  try {
    const pdfUrl = await generateClientInvoicePDF({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      clientName: invoice.clientName,
      clientEmail: invoice.clientEmail,
      clientAddress: invoice.clientAddress,
      lineItems,
      subtotal: totals.subtotal,
      taxRate: totals.taxRate,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      currency,
      dueDate: invoice.dueDate,
      notes: invoice.notes,
      company: invoice.company,
      task: invoice.task,
      companyId: scoped,
    });
    const updated = await prisma.clientInvoice.update({
      where: { id: invoice.id },
      data: { pdfUrl, status: 'draft' },
    });
    return asInvoice(updated);
  } catch {
    return asInvoice(invoice);
  }
}

export async function sendCompanyInvoice(companyId: number, invoiceId: number): Promise<DomainInvoice> {
  const scoped = requireCompanyId(companyId);
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId, companyId: scoped },
    include: { company: { select: { name: true } } },
  });
  if (!invoice) throw new Error('Invoice not found in this company');
  if (invoice.status === 'sent' || invoice.status === 'paid') return asInvoice(invoice);
  if (invoice.status === 'void') throw new Error('This invoice is void');

  if (invoice.clientEmail && invoice.pdfUrl) {
    await sendEmail({
      to: invoice.clientEmail,
      subject: `Invoice ${invoice.invoiceNumber} from ${invoice.company.name}`,
      html: `<p>Dear ${invoice.clientName},</p>
<p>Please find your invoice for cleaning services.</p>
<p><strong>Amount due:</strong> ${Number(invoice.totalAmount).toFixed(2)}</p>
<p><a href="${invoice.pdfUrl}">View / Download Invoice</a></p>
<p>Thank you,<br/>${invoice.company.name}</p>`,
    });
  }

  const updated = await prisma.clientInvoice.update({
    where: { id: invoice.id },
    data: { status: 'sent', sentAt: new Date() },
  });
  await maybeAutoSyncInvoice(scoped, invoice.id, 'send').catch(() => undefined);
  return asInvoice(updated);
}
