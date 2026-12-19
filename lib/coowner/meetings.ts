import prisma from '@/lib/prisma';
import { sendEmail } from '@/lib/email';
import { createNotification } from '@/lib/notifications';
import { sendSMS } from '@/lib/sms';
import { buildCompanySlug } from '@/lib/company-slug';
import { isAiCoownerEnabled, isAiCoownerGloballyEnabled } from './flags';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { getCoownerPlatformSettings } from './platform-settings';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { companyLocalClock } from './time';
import { requireCompanyId, scopedIdWhere } from './scope';
import { getRoleTemplate } from './roles';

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
  return /\b(everyone|all of you|each of you|round table|go around)\b/i.test(String(text || ''));
}

export function pickMeetingSpeakers(
  agents: MeetingAgent[],
  text: string,
  kickoff = false
): MeetingAgent[] {
  const active = agents
    .filter((agent) => agent.status === 'active')
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.id - b.id);
  if (!active.length) return [];
  const spoken = String(text || '');
  if (kickoff || wantsFullTeamRound(spoken)) return active;
  const named = active.filter((agent) => spoken.toLowerCase().includes(agent.name.toLowerCase()));
  if (named.length) return named.slice(0, 1);
  const matched = active.filter((agent) => ROLE_HINTS[agent.role]?.test(spoken));
  if (matched.length === 1) return matched;
  if (matched.length > 1) {
    const lead = matched.find((agent) => agent.role === 'operations') || matched[0];
    return [lead];
  }
  const fallback =
    active.find((agent) => agent.role === 'operations') ||
    active.find((agent) => agent.role === 'insights') ||
    active[0];
  return fallback ? [fallback] : [];
}

export function meetingWelcomeLine(agent: MeetingAgent): string {
  const role = getRoleTemplate(agent.role).label;
  return `Good day. ${agent.name}, ${role}. Ready when you are.`;
}

export function wantsEmailedReport(text: string, offerPending: boolean): boolean {
  const spoken = String(text || '').trim();
  if (/\b(email|e-mail|send).{0,40}\b(report|summary|standup|stand-up|notes)\b/i.test(spoken)) return true;
  if (/\b(send (it|that|this) to (my )?email)\b/i.test(spoken)) return true;
  if (offerPending && /^(yes|yeah|yep|please|sure|ok|okay)\b/i.test(spoken)) return true;
  return false;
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
    where: { companyId: requireCompanyId(companyId), status: 'active' },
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
  return prisma.coownerMeeting.update({
    where: { id: meeting.id },
    data: { status: 'ended', endedAt: new Date() },
  });
}

export function buildMeetingReportHtml(input: {
  companyName: string;
  dateKey: string;
  messages: Array<{ speakerKind: string; content: string; agent?: { name: string; role: string } | null }>;
}) {
  const rows = input.messages
    .filter((message) => message.speakerKind !== 'system' || message.content)
    .map((message) => {
      const who =
        message.speakerKind === 'owner'
          ? 'You'
          : message.agent
            ? `${message.agent.name} · ${getRoleTemplate(message.agent.role).label}`
            : 'Standup';
      return `<p><b>${who}</b><br/>${escapeHtml(message.content).replace(/\n/g, '<br/>')}</p>`;
    })
    .join('');
  return `<h2>${escapeHtml(input.companyName)} standup · ${escapeHtml(input.dateKey)}</h2>${rows}`;
}

function escapeHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function emailMeetingReport(companyId: number, meetingId: number, userId: number) {
  const meeting = await getMeetingForHost(companyId, meetingId, userId);
  if (!meeting) throw new Error('Meeting not found');
  const [company, host, guardrails] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }),
    prisma.user.findFirst({ where: { id: userId, companyId }, select: { email: true, firstName: true } }),
    getOrCreateCompanyGuardrails(companyId),
  ]);
  if (!host?.email) throw new Error('Your account has no email address');
  const clock = companyLocalClock(guardrails.timezone);
  const sent = await sendEmail({
    to: host.email,
    subject: `${company?.name || 'Company'} AI Workforce standup · ${clock.dateKey}`,
    html: buildMeetingReportHtml({
      companyName: company?.name || 'Company',
      dateKey: clock.dateKey,
      messages: meeting.messages,
    }),
  });
  if (!sent) throw new Error('Could not send the standup report email');
  await prisma.coownerMeeting.update({
    where: { id: meeting.id },
    data: { reportEmailSentAt: new Date(), offerEmail: false },
  });
  await appendMeetingMessage({
    companyId,
    meetingId,
    speakerKind: 'system',
    content: `I sent the standup report to ${host.email}.`,
  });
  return { email: host.email };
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
