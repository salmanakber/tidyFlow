import prisma from '@/lib/prisma';
import { sendEmail } from '@/lib/email';
import { createNotification } from '@/lib/notifications';
import { sendSMS } from '@/lib/sms';
import { buildCompanySlug } from '@/lib/company-slug';
import { isAiCoownerEnabled, isAiCoownerGloballyEnabled } from './flags';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { assertLiveMinutesAvailable } from './live-minutes';
import { getCoownerPlatformSettings } from './platform-settings';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { companyLocalClock } from './time';
import { requireCompanyId, scopedIdWhere } from './scope';
import { excludeMcpConnectorAgentWhere } from './mcp-agent';
import { getRoleTemplate } from './roles';
import { isBroadcast, pickCoordinator, routeOwnerTurn } from './route-turn';
import { checkReportEmailLimit } from './rate-limit';

export {
  asksForMeetingReport,
  asksToEmailReport,
  confirmsEmailedReport,
  wantsEmailedReport,
  wantsEndMeeting,
} from './meeting-phrases';

export type MeetingAgent = {
  id: number;
  name: string;
  role: string;
  status: string;
  tone?: string;
};

const ROLE_ORDER = ['dispatcher', 'operations', 'customer_care', 'finance', 'insights', 'hr', 'custom'];

const ROLE_HINTS: Record<string, RegExp> = {
  dispatcher: /\b(assign|unassigned|dispatch|who is free|fill .*jobs?)\b/i,
  operations: /\b(today|late|jobs?|ops|operations?|schedule)\b/i,
  customer_care: /\b(customers?|clients?|bookings?|complaints?|guests?)\b/i,
  finance: /\b(invoices?|revenue|bills?|overdue|payroll|money)\b/i,
  insights: /\b(reports?|insights?|how is the business|overview|summary)\b/i,
  hr: /\b(crew|cleaners?|shifts?|staff|late start|hiring)\b/i,
};

export function wantsFullTeamRound(text: string): boolean {
  return isBroadcast(text);
}

export function pickMeetingSpeakers(
  agents: MeetingAgent[],
  text: string,
  kickoff = false,
  lastAgentId?: number | null
): MeetingAgent[] {
  if (kickoff) {
    const coordinator = pickCoordinator(agents);
    return coordinator ? [coordinator] : [];
  }
  const decision = routeOwnerTurn({ agents, text, kickoff, lastAgentId, speakerKind: 'owner' });
  const picked = agents.filter((agent) => decision.agentIds.includes(agent.id));
  if (decision.mode === 'broadcast') {
    return picked.sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.id - b.id);
  }
  return picked.sort((a, b) => decision.agentIds.indexOf(a.id) - decision.agentIds.indexOf(b.id));
}

export function meetingWelcomeLine(agent: MeetingAgent): string {
  const role = getRoleTemplate(agent.role).label;
  return `Good day. ${agent.name}, ${role}. Ready when you are.`;
}

export function meetingInviteDue(input: {
  enabled: boolean;
  meetingTime: string;
  lastInviteDate?: string | null;
  dateKey: string;
  hhmm: string;
}): boolean {
  if (!input.enabled) return false;
  if (input.lastInviteDate === input.dateKey) return false;
  return input.hhmm >= input.meetingTime;
}

export function appBaseUrl(): string {
  return String(process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000').replace(
    /\/$/,
    ''
  );
}

export async function listActiveMeetingAgents(companyId: number) {
  return prisma.coownerAgent.findMany({
    where: { companyId: requireCompanyId(companyId), status: 'active', ...excludeMcpConnectorAgentWhere },
    orderBy: { id: 'asc' },
  });
}

export async function getMeetingForHost(companyId: number, meetingId: number, userId: number) {
  return prisma.coownerMeeting.findFirst({
    where: { ...scopedIdWhere(companyId, meetingId), hostUserId: userId },
    include: {
      messages: { orderBy: { id: 'asc' }, include: { agent: { select: { id: true, name: true, role: true, avatarUrl: true, colorPalette: true } } } },
    },
  });
}

// Voice heartbeats and relay authentication never need the transcript.
export function getMeetingHeader(companyId: number, meetingId: number, userId: number) {
  return prisma.coownerMeeting.findFirst({
    where: { ...scopedIdWhere(companyId, meetingId), hostUserId: userId },
    select: { id: true, status: true },
  });
}

export function getMeetingTurnContext(companyId: number, meetingId: number, userId: number) {
  return prisma.coownerMeeting.findFirst({
    where: { ...scopedIdWhere(companyId, meetingId), hostUserId: userId, status: 'live' },
    select: {
      id: true, offerEmail: true, reportEmailSentAt: true,
      messages: {
        orderBy: { id: 'desc' }, take: 4,
        select: { speakerKind: true, agentId: true, content: true },
      },
    },
  });
}

export async function startMeeting(input: {
  companyId: number;
  userId: number;
  kind?: 'instant' | 'scheduled';
}) {
  const companyId = requireCompanyId(input.companyId);
  const existing = await prisma.coownerMeeting.findFirst({
    where: { companyId, hostUserId: input.userId, status: 'live' },
    orderBy: { id: 'desc' },
  });
  if (existing) return existing;
  await assertLiveMinutesAvailable(companyId);
  return prisma.coownerMeeting.create({
    data: {
      companyId,
      hostUserId: input.userId,
      kind: input.kind === 'scheduled' ? 'scheduled' : 'instant',
      title: 'AI Workforce standup',
      status: 'live',
    },
  });
}

export async function appendMeetingMessage(input: {
  companyId: number;
  meetingId: number;
  speakerKind: 'owner' | 'agent' | 'system';
  agentId?: number | null;
  content: string;
  inputMode?: string;
}) {
  return prisma.coownerMeetingMessage.create({
    data: {
      companyId: requireCompanyId(input.companyId),
      meetingId: input.meetingId,
      speakerKind: input.speakerKind,
      agentId: input.agentId || null,
      content: input.content,
      inputMode: input.inputMode === 'voice' ? 'voice' : 'text',
    },
  });
}

export async function endMeeting(companyId: number, meetingId: number, userId: number) {
  const meeting = await prisma.coownerMeeting.findFirst({
    where: { ...scopedIdWhere(companyId, meetingId), hostUserId: userId },
  });
  if (!meeting) throw new Error('Meeting not found');
  const ended = await prisma.coownerMeeting.update({
    where: { id: meeting.id },
    data: { status: 'ended', endedAt: new Date() },
  });
  const { closeMeetingVoiceSessions } = await import('./meeting-voice');
  await closeMeetingVoiceSessions({ companyId, meetingId: meeting.id, reason: 'meeting_ended' }).catch(() => undefined);
  const { recordMeetingOutcomes } = await import('./meeting-close');
  await recordMeetingOutcomes(companyId, meeting.id).catch((error) => {
    console.error('[AI Workforce] Meeting outcome recording failed', meeting.id, error);
  });
  return prisma.coownerMeeting.findUnique({ where: { id: ended.id } });
}

export function buildMeetingReportHtml(input: {
  companyName: string;
  dateKey: string;
  hostName?: string | null;
  messages: Array<{ speakerKind: string; content: string; agent?: { name: string; role: string } | null }>;
}) {
  const rows = input.messages
    .filter((message) => message.speakerKind !== 'system' || message.content)
    .map((message) => {
      const owner = message.speakerKind === 'owner';
      const who = owner
        ? 'You'
        : message.agent
          ? `${message.agent.name} · ${getRoleTemplate(message.agent.role).label}`
          : 'AI Workforce';
      return `<tr>
        <td style="padding:0 0 14px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${owner ? '#FFF7ED' : '#F8FAFC'};border:1px solid ${owner ? '#FDBA74' : '#E2E8F0'};border-radius:14px;">
            <tr>
              <td style="padding:14px 16px;">
                <p style="margin:0 0 6px 0;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${owner ? '#C2410C' : '#0F766E'};">${escapeHtml(who)}</p>
                <p style="margin:0;font-size:14px;line-height:1.55;color:#0F172A;">${escapeHtml(message.content).replace(/\n/g, '<br/>')}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#F4F7FB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F7FB;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #E2E8F0;">
            <tr>
              <td style="background:#0B1C28;padding:28px 28px 24px 28px;">
                <p style="margin:0 0 8px 0;color:#F59E0B;font-size:11px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;">TidyFlow · AI Workforce</p>
                <h1 style="margin:0;color:#ffffff;font-size:24px;line-height:1.25;">Standup report</h1>
                <p style="margin:10px 0 0 0;color:#CBD5E1;font-size:14px;">${escapeHtml(input.companyName)} · ${escapeHtml(input.dateKey)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 28px 8px 28px;">
                <p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#334155;">Hello ${escapeHtml(input.hostName || 'there')}, here is the confirmed standup from your AI Workforce meeting. This copy was sent only after you asked for it.</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows || '<tr><td style="color:#64748B;font-size:14px;">No meeting notes were recorded.</td></tr>'}</table>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 28px 28px 28px;">
                <p style="margin:0;font-size:12px;line-height:1.5;color:#94A3B8;">This report goes only to the meeting host. A second copy is not sent for the same meeting.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function escapeHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function emailMeetingReport(
  companyId: number,
  meetingId: number,
  userId: number,
  input?: { confirm?: boolean }
) {
  if (!input?.confirm) throw new Error('Please confirm before the standup report is emailed');
  const meeting = await getMeetingForHost(companyId, meetingId, userId);
  if (!meeting) throw new Error('Meeting not found');
  if (!meeting.offerEmail && !meeting.reportEmailSentAt) {
    throw new Error('Ask for the report first, then confirm the email');
  }
  const [company, host, guardrails] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }),
    prisma.user.findFirst({
      where: { id: userId, companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
      select: { email: true, firstName: true },
    }),
    getOrCreateCompanyGuardrails(companyId),
  ]);
  if (!host?.email) throw new Error('Your account has no email address');
  if (meeting.reportEmailSentAt) {
    return { email: host.email, alreadySent: true };
  }
  if (!meeting.messages.some((message) => message.speakerKind === 'agent')) {
    throw new Error('There is no standup report to email yet');
  }
  const rate = checkReportEmailLimit({ userId, companyId });
  if (!rate.allowed) throw new Error('Please wait before sending another report email');

  const claimed = await prisma.coownerMeeting.updateMany({
    where: { id: meeting.id, companyId, hostUserId: userId, reportEmailSentAt: null },
    data: { reportEmailSentAt: new Date(), offerEmail: false },
  });
  if (claimed.count === 0) {
    return { email: host.email, alreadySent: true };
  }

  const clock = companyLocalClock(guardrails.timezone);
  try {
    const sent = await sendEmail({
      to: host.email,
      subject: `${company?.name || 'Company'} standup report · ${clock.dateKey}`,
      html: buildMeetingReportHtml({
        companyName: company?.name || 'Company',
        dateKey: clock.dateKey,
        hostName: host.firstName,
        messages: meeting.messages,
      }),
    });
    if (!sent) throw new Error('Could not send the standup report email');
  } catch (error) {
    await prisma.coownerMeeting.updateMany({
      where: { id: meeting.id, companyId, hostUserId: userId },
      data: { reportEmailSentAt: null, offerEmail: true },
    });
    throw error;
  }

  await appendMeetingMessage({
    companyId,
    meetingId,
    speakerKind: 'system',
    content: `I sent the standup report to ${host.email}.`,
  });
  return { email: host.email, alreadySent: false };
}

async function inviteOwnerToMeeting(companyId: number) {
  const [company, guardrails, agents] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true, name: true, aiCoownerEnabled: true, planTier: true },
    }),
    getOrCreateCompanyGuardrails(companyId),
    listActiveMeetingAgents(companyId),
  ]);
  const settings = await getCoownerPlatformSettings();
  if (
    !company ||
    !agents.length ||
    !(await getAiWorkforcePlanAllowance(company.planTier)).enabled ||
    !isAiCoownerEnabled({
      companyEnabled: company.aiCoownerEnabled,
      platformEnabled: settings.platformEnabled,
    })
  ) {
    return { invited: 0, skipped: true };
  }

  const clock = companyLocalClock(guardrails.timezone);
  if (
    !meetingInviteDue({
      enabled: guardrails.meetingEnabled,
      meetingTime: guardrails.meetingTime,
      lastInviteDate: guardrails.lastMeetingInviteDate,
      dateKey: clock.dateKey,
      hhmm: clock.hhmm,
    })
  ) {
    return { invited: 0, skipped: true };
  }

  const owners = await prisma.user.findMany({
    where: { companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
    select: { id: true, email: true, phone: true, firstName: true },
  });
  const slug = buildCompanySlug(company);
  const joinUrl = `${appBaseUrl()}/${slug}/ai-workforce?meeting=join`;
  const title = 'Your AI Workforce standup is ready';
  const body = `Join the meeting with your agents: ${joinUrl}`;

  let invited = 0;
  for (const owner of owners) {
    await createNotification({
      userId: owner.id,
      title,
      message: 'Your agents are ready for standup. Open AI Workforce to join.',
      type: 'coowner_meeting',
      metadata: { joinUrl },
    });
    if (guardrails.meetingNotifyEmail && owner.email) {
      await sendEmail({
        to: owner.email,
        subject: title,
        html: `<p>Hi ${escapeHtml(owner.firstName || 'there')},</p><p>Your AI Workforce standup is ready. The agents can brief you on today and email the report afterwards.</p><p><a href="${joinUrl}">Join the meeting</a></p>`,
      }).catch(() => undefined);
    }
    if (guardrails.meetingNotifySms && owner.phone) {
      await sendSMS({ to: owner.phone, message: body }).catch(() => false);
    }
    invited += 1;
  }

  await prisma.coownerCompanySettings.update({
    where: { companyId },
    data: { lastMeetingInviteDate: clock.dateKey },
  });
  return { invited, skipped: false };
}

export async function runMeetingInvites() {
  if (!isAiCoownerGloballyEnabled()) {
    return { skipped: true, companies: 0, invited: 0 };
  }
  const settings = await getCoownerPlatformSettings();
  if (!settings.platformEnabled) {
    return { skipped: true, companies: 0, invited: 0 };
  }
  const companies = await prisma.company.findMany({
    where: { aiCoownerEnabled: true },
    select: { id: true },
  });
  let invited = 0;
  for (const company of companies) {
    try {
      const result = await inviteOwnerToMeeting(company.id);
      invited += result.invited;
    } catch (error) {
      console.error('[AI Workforce] Meeting invite failed for company', company.id, error);
    }
  }
  return { skipped: false, companies: companies.length, invited };
}
