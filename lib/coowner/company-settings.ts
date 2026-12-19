import prisma from '@/lib/prisma';
import { getCoownerPlatformSettings } from './platform-settings';
import { requireCompanyId } from './scope';
import { parseHhMm } from './time';

export type CoownerCompanyGuardrails = {
  companyId: number;
  timezone: string;
  quietHoursStart: string;
  quietHoursEnd: string;
  briefingHour: number;
  clockInGraceMinutes: number;
  followupWaitMinutes: number;
  notifyInApp: boolean;
  notifyPush: boolean;
  notifyEmail: boolean;
  meetingEnabled: boolean;
  meetingTime: string;
  meetingNotifyEmail: boolean;
  meetingNotifySms: boolean;
  lastMeetingInviteDate: string | null;
};

export async function getCompanyTimezone(companyId: number): Promise<string> {
  const scoped = requireCompanyId(companyId);
  const config = await prisma.adminConfiguration.findUnique({
    where: { companyId: scoped },
    select: { timezone: true },
  });
  return config?.timezone || 'UTC';
}

export async function getOrCreateCompanyGuardrails(companyId: number): Promise<CoownerCompanyGuardrails> {
  const scoped = requireCompanyId(companyId);
  const [existing, platform, timezone] = await Promise.all([
    prisma.coownerCompanySettings.findUnique({ where: { companyId: scoped } }),
    getCoownerPlatformSettings(),
    getCompanyTimezone(scoped),
  ]);
  const row =
    existing ||
    (await prisma.coownerCompanySettings.create({
      data: {
        companyId: scoped,
        quietHoursStart: platform.defaultQuietHoursStart,
        quietHoursEnd: platform.defaultQuietHoursEnd,
        briefingHour: platform.defaultBriefingHour,
        clockInGraceMinutes: platform.defaultClockInGraceMinutes,
        followupWaitMinutes: platform.defaultFollowupWaitMinutes,
      },
    }));
  return {
    companyId: scoped,
    timezone,
    quietHoursStart: parseHhMm(row.quietHoursStart, platform.defaultQuietHoursStart),
    quietHoursEnd: parseHhMm(row.quietHoursEnd, platform.defaultQuietHoursEnd),
    briefingHour: row.briefingHour,
    clockInGraceMinutes: row.clockInGraceMinutes,
    followupWaitMinutes: row.followupWaitMinutes,
    notifyInApp: row.notifyInApp,
    notifyPush: row.notifyPush,
    notifyEmail: row.notifyEmail,
    meetingEnabled: row.meetingEnabled,
    meetingTime: parseHhMm(row.meetingTime, '09:00'),
    meetingNotifyEmail: row.meetingNotifyEmail,
    meetingNotifySms: row.meetingNotifySms,
    lastMeetingInviteDate: row.lastMeetingInviteDate,
  };
}

export async function updateCompanyGuardrails(
  companyId: number,
  patch: Partial<{
    quietHoursStart: string;
    quietHoursEnd: string;
    briefingHour: number;
    clockInGraceMinutes: number;
    followupWaitMinutes: number;
    notifyInApp: boolean;
    notifyPush: boolean;
    notifyEmail: boolean;
    meetingEnabled: boolean;
    meetingTime: string;
    meetingNotifyEmail: boolean;
    meetingNotifySms: boolean;
  }>
): Promise<CoownerCompanyGuardrails> {
  const current = await getOrCreateCompanyGuardrails(companyId);
  const scoped = requireCompanyId(companyId);
  const briefingHour = Math.min(23, Math.max(0, Number(patch.briefingHour ?? current.briefingHour)));
  await prisma.coownerCompanySettings.update({
    where: { companyId: scoped },
    data: {
      quietHoursStart: patch.quietHoursStart
        ? parseHhMm(patch.quietHoursStart, current.quietHoursStart)
        : current.quietHoursStart,
      quietHoursEnd: patch.quietHoursEnd
        ? parseHhMm(patch.quietHoursEnd, current.quietHoursEnd)
        : current.quietHoursEnd,
      briefingHour: Number.isFinite(briefingHour) ? briefingHour : current.briefingHour,
      clockInGraceMinutes:
        patch.clockInGraceMinutes == null
          ? current.clockInGraceMinutes
          : Math.min(120, Math.max(0, Number(patch.clockInGraceMinutes))),
      followupWaitMinutes:
        patch.followupWaitMinutes == null
          ? current.followupWaitMinutes
          : Math.min(240, Math.max(5, Number(patch.followupWaitMinutes))),
      notifyInApp: patch.notifyInApp ?? current.notifyInApp,
      notifyPush: patch.notifyPush ?? current.notifyPush,
      notifyEmail: patch.notifyEmail ?? current.notifyEmail,
      meetingEnabled: patch.meetingEnabled ?? current.meetingEnabled,
      meetingTime: patch.meetingTime ? parseHhMm(patch.meetingTime, current.meetingTime) : current.meetingTime,
      meetingNotifyEmail: patch.meetingNotifyEmail ?? current.meetingNotifyEmail,
      meetingNotifySms: patch.meetingNotifySms ?? current.meetingNotifySms,
    },
  });
  return getOrCreateCompanyGuardrails(scoped);
}
