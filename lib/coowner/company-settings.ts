import prisma from '@/lib/prisma';
import { getCoownerPlatformSettings } from './platform-settings';
import { requireCompanyId } from './scope';
import { parseHhMm } from './time';

export function isPrismaUniqueConflict(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002'
  );
}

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
  autonomousEnabled: boolean;
  backgroundAiEnabled: boolean;
  notifySms: boolean;
  dailyAnalysisLimit: number;
  emergencyPaused: boolean;
  meetingVoicePaused: boolean;
  collaborationPaused: boolean;
  pauseReason: string | null;
};

export async function getCompanyTimezone(companyId: number): Promise<string> {
  const scoped = requireCompanyId(companyId);
  const config = await prisma.adminConfiguration.findUnique({
    where: { companyId: scoped },
    select: { timezone: true },
  });
  return config?.timezone || 'UTC';
}

async function loadOrCreateCompanySettings(
  companyId: number,
  defaults: {
    quietHoursStart: string;
    quietHoursEnd: string;
    briefingHour: number;
    clockInGraceMinutes: number;
    followupWaitMinutes: number;
  }
) {
  const existing = await prisma.coownerCompanySettings.findUnique({ where: { companyId } });
  if (existing) return existing;
  try {
    return await prisma.coownerCompanySettings.upsert({
      where: { companyId },
      create: {
        companyId,
        quietHoursStart: defaults.quietHoursStart,
        quietHoursEnd: defaults.quietHoursEnd,
        briefingHour: defaults.briefingHour,
        clockInGraceMinutes: defaults.clockInGraceMinutes,
        followupWaitMinutes: defaults.followupWaitMinutes,
      },
      update: {},
    });
  } catch (error) {
    if (!isPrismaUniqueConflict(error)) throw error;
    const raced = await prisma.coownerCompanySettings.findUnique({ where: { companyId } });
    if (raced) return raced;
    throw error;
  }
}

export async function getOrCreateCompanyGuardrails(companyId: number): Promise<CoownerCompanyGuardrails> {
  const scoped = requireCompanyId(companyId);
  const [platform, timezone] = await Promise.all([
    getCoownerPlatformSettings(),
    getCompanyTimezone(scoped),
  ]);
  const row = await loadOrCreateCompanySettings(scoped, {
    quietHoursStart: platform.defaultQuietHoursStart,
    quietHoursEnd: platform.defaultQuietHoursEnd,
    briefingHour: platform.defaultBriefingHour,
    clockInGraceMinutes: platform.defaultClockInGraceMinutes,
    followupWaitMinutes: platform.defaultFollowupWaitMinutes,
  });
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
    autonomousEnabled: row.autonomousEnabled,
    backgroundAiEnabled: row.backgroundAiEnabled,
    notifySms: row.notifySms,
    dailyAnalysisLimit: row.dailyAnalysisLimit,
    emergencyPaused: Boolean(row.emergencyPaused),
    meetingVoicePaused: Boolean(row.meetingVoicePaused),
    collaborationPaused: Boolean(row.collaborationPaused),
    pauseReason: row.pauseReason || null,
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
    autonomousEnabled: boolean;
    backgroundAiEnabled: boolean;
    notifySms: boolean;
    dailyAnalysisLimit: number;
    emergencyPaused: boolean;
    meetingVoicePaused: boolean;
    collaborationPaused: boolean;
    pauseReason: string | null;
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
      autonomousEnabled: patch.autonomousEnabled ?? current.autonomousEnabled,
      backgroundAiEnabled: patch.backgroundAiEnabled ?? current.backgroundAiEnabled,
      emergencyPaused: patch.emergencyPaused ?? current.emergencyPaused,
      meetingVoicePaused: patch.meetingVoicePaused ?? current.meetingVoicePaused,
      collaborationPaused: patch.collaborationPaused ?? current.collaborationPaused,
      pauseReason:
        patch.pauseReason !== undefined
          ? patch.pauseReason
          : patch.emergencyPaused === true
            ? current.pauseReason || 'AI Workforce is paused by the owner.'
            : patch.emergencyPaused === false
              ? null
              : current.pauseReason,
      notifySms: patch.notifySms ?? current.notifySms,
      dailyAnalysisLimit:
        patch.dailyAnalysisLimit == null
          ? current.dailyAnalysisLimit
          : Math.min(12, Math.max(0, Number(patch.dailyAnalysisLimit))),
    },
  });
  return getOrCreateCompanyGuardrails(scoped);
}
