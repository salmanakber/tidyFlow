import prisma from '@/lib/prisma';
import { sendEmail } from '@/lib/email';
import { createNotification } from '@/lib/notifications';
import { sendSMS } from '@/lib/sms';
import { getOrCreateCompanyGuardrails } from './company-settings';
import {
  channelAlreadyDelivered,
  mergeChannelResults,
  summarizeDelivery,
  noticeRetryDue,
  shouldRetryNotice,
  type ChannelResult,
} from './notice-delivery';
import { nextRetryAt } from './queue-policy';
import { requireCompanyId } from './scope';
import { companyLocalClock, isInQuietHours } from './time';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function enqueueNotice(input: {
  companyId: number;
  kind: string;
  priority?: string;
  dedupeKey: string;
  title: string;
  body: string;
  entityType?: string | null;
  entityId?: number | null;
}) {
  const companyId = requireCompanyId(input.companyId);
  const existing = await prisma.coownerNotice.findUnique({
    where: { companyId_dedupeKey: { companyId, dedupeKey: input.dedupeKey } },
  });
  if (existing) return existing;
  try {
    return await prisma.coownerNotice.create({
      data: {
        companyId,
        kind: input.kind,
        priority: input.priority || 'normal',
        dedupeKey: input.dedupeKey,
        title: input.title.slice(0, 180),
        body: input.body.slice(0, 2000),
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        status: 'pending',
        nextRetryAt: new Date(),
      },
    });
  } catch {
    return prisma.coownerNotice.findUnique({
      where: { companyId_dedupeKey: { companyId, dedupeKey: input.dedupeKey } },
    });
  }
}

async function deliverNotice(companyId: number, noticeId: number): Promise<boolean> {
  const notice = await prisma.coownerNotice.findFirst({
    where: { id: noticeId, companyId },
  });
  if (!notice || notice.status === 'delivered') return false;

  const guardrails = await getOrCreateCompanyGuardrails(companyId);
  const clock = companyLocalClock(guardrails.timezone);
  const quiet = isInQuietHours(clock.hhmm, guardrails.quietHoursStart, guardrails.quietHoursEnd);
  if (quiet && notice.priority !== 'critical') {
    await prisma.coownerNotice.update({
      where: { id: notice.id },
      data: { nextRetryAt: new Date(Date.now() + 30 * 60 * 1000) },
    });
    return false;
  }

  const owners = await prisma.user.findMany({
    where: { companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
    select: { id: true, email: true, phone: true },
  });

  const previous = Array.isArray(notice.channels) ? (notice.channels as ChannelResult[]) : [];
  const results: ChannelResult[] = [];
  const wantInApp = guardrails.notifyInApp || guardrails.notifyPush;
  const wantEmail = guardrails.notifyEmail;
  const wantSms = guardrails.notifySms || (notice.kind === 'approval' && guardrails.meetingNotifySms);

  for (const owner of owners) {
    if (wantInApp && !channelAlreadyDelivered(previous, 'inApp', owner.id)) {
      try {
        await createNotification({
          userId: owner.id,
          title: notice.title,
          message: notice.body,
          type: notice.kind === 'approval' ? 'coowner_approval' : 'coowner_attention',
          skipPush: !guardrails.notifyPush,
          metadata: { noticeId: notice.id, entityId: notice.entityId },
        });
        results.push({ channel: 'inApp', attempted: true, ok: true, userId: owner.id });
      } catch {
        results.push({ channel: 'inApp', attempted: true, ok: false, userId: owner.id });
      }
    }
    if (wantEmail && owner.email && !channelAlreadyDelivered(previous, 'email', owner.id)) {
      const ok = await sendEmail({
        to: owner.email,
        subject: notice.title,
        html: `<p>${escapeHtml(notice.body)}</p><p>Open AI Workforce to review this.</p>`,
      }).catch(() => false);
      results.push({ channel: 'email', attempted: true, ok: Boolean(ok), userId: owner.id });
    }
    if (
      wantSms &&
      owner.phone &&
      (notice.priority === 'high' || notice.priority === 'critical' || notice.kind === 'approval') &&
      !channelAlreadyDelivered(previous, 'sms', owner.id)
    ) {
      const ok = await sendSMS({
        to: owner.phone,
        message: `${notice.title}. ${notice.body}`.slice(0, 300),
      }).catch(() => false);
      results.push({ channel: 'sms', attempted: true, ok: Boolean(ok), userId: owner.id });
    }
  }

  const channels = mergeChannelResults(previous, results);
  const summary = summarizeDelivery(channels);
  const attempts = notice.attempts + 1;
  await prisma.coownerNotice.update({
    where: { id: notice.id },
    data: {
      status: summary.status,
      attempts,
      channels,
      deliveredAt: summary.delivered ? new Date() : null,
      nextRetryAt:
        summary.delivered || summary.status === 'pending'
          ? summary.status === 'pending'
            ? new Date(Date.now() + 60 * 60 * 1000)
            : null
          : !shouldRetryNotice(summary.status, attempts)
            ? null
            : nextRetryAt(attempts),
    },
  });
  return summary.delivered;
}

export async function flushCompanyNotices(companyId: number, now = new Date()) {
  const scoped = requireCompanyId(companyId);
  const rows = await prisma.coownerNotice.findMany({
    where: {
      companyId: scoped,
      status: { in: ['pending', 'failed', 'partial'] },
      OR: [
        { status: 'pending', OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] },
        { status: { in: ['failed', 'partial'] }, attempts: { lt: 4 }, nextRetryAt: { lte: now } },
      ],
    },
    orderBy: { id: 'asc' },
    take: 20,
  });
  let delivered = 0;
  for (const row of rows) {
    if (!noticeRetryDue(row, now)) continue;
    if (await deliverNotice(scoped, row.id)) delivered += 1;
  }
  return delivered;
}

export async function remindPendingApprovals(companyId: number, now = new Date()) {
  const scoped = requireCompanyId(companyId);
  const cutoff = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  const pending = await prisma.coownerApproval.findMany({
    where: { companyId: scoped, status: 'pending', createdAt: { lte: cutoff } },
    include: { agent: { select: { name: true } }, action: { select: { toolName: true, reason: true } } },
    take: 10,
  });
  for (const approval of pending) {
    await enqueueNotice({
      companyId: scoped,
      kind: 'approval_reminder',
      priority: 'high',
      dedupeKey: `approval_reminder:${approval.id}:${now.toISOString().slice(0, 10)}`,
      title: `${approval.agent.name} is still waiting for your decision`,
      body: approval.action.reason || `Please approve or decline ${approval.action.toolName}.`,
      entityType: 'approval',
      entityId: approval.id,
    });
  }
}
