import prisma from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { sendEmail } from '@/lib/email';
import { sendSMS } from '@/lib/sms';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { requireCompanyId } from './scope';
import { companyLocalClock, isInQuietHours } from './time';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function notifyPendingApproval(companyId: number, approvalId: number): Promise<boolean> {
  const scoped = requireCompanyId(companyId);
  const approval = await prisma.coownerApproval.findFirst({
    where: { id: approvalId, companyId: scoped, status: 'pending' },
    include: {
      agent: { select: { name: true } },
      action: { select: { toolName: true, reason: true, resultSummary: true } },
    },
  });
  if (!approval || approval.notifiedAt) return false;

  const guardrails = await getOrCreateCompanyGuardrails(scoped);
  const clock = companyLocalClock(guardrails.timezone);
  if (isInQuietHours(clock.hhmm, guardrails.quietHoursStart, guardrails.quietHoursEnd)) {
    return false;
  }

  const title = `${approval.agent.name} needs your approval`;
  const why = approval.action.reason || approval.action.resultSummary || 'This action needs your confirmation.';
  const body = `${approval.agent.name} wants to run ${approval.action.toolName}. ${why}`;

  const owners = await prisma.user.findMany({
    where: { companyId: scoped, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
    select: { id: true, email: true, phone: true },
  });

  for (const owner of owners) {
    if (guardrails.notifyInApp || guardrails.notifyPush) {
      await createNotification({
        userId: owner.id,
        title,
        message: body,
        type: 'coowner_approval',
        skipPush: !guardrails.notifyPush,
        metadata: { approvalId: approval.id, agentId: approval.agentId },
      });
    }
    if (guardrails.notifyEmail && owner.email) {
      await sendEmail({
        to: owner.email,
        subject: title,
        html: `<p>${escapeHtml(body)}</p><p>Open AI Workforce to approve or decline. The agent will keep working on other tasks meanwhile.</p>`,
      }).catch(() => undefined);
    }
    if (guardrails.meetingNotifySms && owner.phone) {
      await sendSMS({
        to: owner.phone,
        message: `${title}. ${body}`.slice(0, 300),
      }).catch(() => false);
    }
  }

  await prisma.coownerApproval.update({
    where: { id: approval.id },
    data: { notifiedAt: new Date() },
  });
  return true;
}

export async function flushApprovalNotices(companyId: number): Promise<number> {
  const pending = await prisma.coownerApproval.findMany({
    where: { companyId: requireCompanyId(companyId), status: 'pending', notifiedAt: null },
    select: { id: true },
    take: 20,
  });
  let sent = 0;
  for (const row of pending) {
    if (await notifyPendingApproval(companyId, row.id)) sent += 1;
  }
  return sent;
}
