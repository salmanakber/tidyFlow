import prisma from '@/lib/prisma';
import { getPlanLimits } from '@/lib/subscription';
import { monthKey } from './budget';
import { CoownerScopeError } from './scope';

export const LIVE_MINUTE_PACKS = [
  { id: '30', minutes: 30, amountCents: 1200, label: '30 extra minutes' },
  { id: '60', minutes: 60, amountCents: 2000, label: '60 extra minutes' },
  { id: '120', minutes: 120, amountCents: 3600, label: '120 extra minutes' },
] as const;

export type LiveMinutePackId = (typeof LIVE_MINUTE_PACKS)[number]['id'];

export type LiveMinuteSnapshot = {
  month: string;
  includedMinutes: number;
  usedSeconds: number;
  extraSeconds: number;
  remainingSeconds: number;
  remainingMinutes: number;
  usedMinutes: number;
  exceeded: boolean;
  packs: typeof LIVE_MINUTE_PACKS;
};

const HEARTBEAT_CAP_SECONDS = 30;
const STALE_SESSION_MS = 90_000;

export function liveMinutesForPlan(tier: string | null | undefined, configured?: number | null): number {
  const plan = String(tier || '').toUpperCase();
  if (configured != null && Number.isFinite(Number(configured))) {
    return Math.max(0, Math.floor(Number(configured)));
  }
  if (plan === 'PREMIUM') return 300;
  if (plan === 'STANDARD') return 120;
  return 0;
}

export function packById(id: string) {
  return LIVE_MINUTE_PACKS.find((pack) => pack.id === id) || null;
}

export function applyLiveSeconds(input: {
  includedMinutes: number;
  usedSeconds: number;
  extraSeconds: number;
  deltaSeconds: number;
}) {
  const includedSeconds = Math.max(0, Math.floor(input.includedMinutes || 0)) * 60;
  let usedSeconds = Math.max(0, Math.floor(input.usedSeconds || 0));
  let extraSeconds = Math.max(0, Math.floor(input.extraSeconds || 0));
  let left = Math.max(0, Math.floor(input.deltaSeconds || 0));

  const includedLeft = Math.max(0, includedSeconds - usedSeconds);
  const fromIncluded = Math.min(left, includedLeft);
  usedSeconds += fromIncluded;
  left -= fromIncluded;

  const fromExtra = Math.min(left, extraSeconds);
  usedSeconds += fromExtra;
  extraSeconds -= fromExtra;
  left -= fromExtra;

  const remainingSeconds = Math.max(0, includedSeconds - usedSeconds) + extraSeconds;
  return {
    usedSeconds,
    extraSeconds,
    consumedSeconds: fromIncluded + fromExtra,
    remainingSeconds,
    exceeded: left > 0 || remainingSeconds <= 0,
  };
}

export function snapshotFromUsage(input: {
  includedMinutes: number;
  usedSeconds: number;
  extraSeconds: number;
  month?: string;
}): LiveMinuteSnapshot {
  const includedMinutes = Math.max(0, Math.floor(input.includedMinutes || 0));
  const usedSeconds = Math.max(0, Math.floor(input.usedSeconds || 0));
  const extraSeconds = Math.max(0, Math.floor(input.extraSeconds || 0));
  const remainingSeconds = Math.max(0, includedMinutes * 60 - usedSeconds) + extraSeconds;
  return {
    month: input.month || monthKey(),
    includedMinutes,
    usedSeconds,
    extraSeconds,
    remainingSeconds,
    remainingMinutes: Math.floor(remainingSeconds / 60),
    usedMinutes: Math.ceil(usedSeconds / 60) || 0,
    exceeded: remainingSeconds <= 0,
    packs: LIVE_MINUTE_PACKS,
  };
}

async function companyLiveAllowance(companyId: number) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { planTier: true, aiLiveExtraSeconds: true },
  });
  const limits = await getPlanLimits(company?.planTier);
  return {
    includedMinutes: liveMinutesForPlan(company?.planTier, limits.aiWorkforceLiveMinutes),
    extraSeconds: Math.max(0, company?.aiLiveExtraSeconds || 0),
  };
}

export async function getLiveMinuteSnapshot(companyId: number): Promise<LiveMinuteSnapshot> {
  const month = monthKey();
  const [allowance, usage] = await Promise.all([
    companyLiveAllowance(companyId),
    prisma.coownerLiveMonth.findUnique({
      where: { companyId_monthKey: { companyId, monthKey: month } },
    }),
  ]);
  return snapshotFromUsage({
    includedMinutes: allowance.includedMinutes,
    usedSeconds: usage?.secondsUsed || 0,
    extraSeconds: allowance.extraSeconds,
    month,
  });
}

async function chargeCompanySeconds(companyId: number, deltaSeconds: number) {
  const month = monthKey();
  return prisma.$transaction(async (tx) => {
    const company = await tx.company.findUnique({
      where: { id: companyId },
      select: { planTier: true, aiLiveExtraSeconds: true },
    });
    if (!company) throw new CoownerScopeError('Company not found', 404);
    const limits = await getPlanLimits(company.planTier);
    const includedMinutes = liveMinutesForPlan(company.planTier, limits.aiWorkforceLiveMinutes);
    const usage = await tx.coownerLiveMonth.upsert({
      where: { companyId_monthKey: { companyId, monthKey: month } },
      create: { companyId, monthKey: month, secondsUsed: 0 },
      update: {},
    });
    const next = applyLiveSeconds({
      includedMinutes,
      usedSeconds: usage.secondsUsed,
      extraSeconds: company.aiLiveExtraSeconds,
      deltaSeconds,
    });
    await tx.coownerLiveMonth.update({
      where: { id: usage.id },
      data: { secondsUsed: next.usedSeconds },
    });
    await tx.company.update({
      where: { id: companyId },
      data: { aiLiveExtraSeconds: next.extraSeconds },
    });
    return snapshotFromUsage({
      includedMinutes,
      usedSeconds: next.usedSeconds,
      extraSeconds: next.extraSeconds,
      month,
    });
  });
}

async function closeStaleSessions(companyId: number) {
  const cutoff = new Date(Date.now() - STALE_SESSION_MS);
  const stale = await prisma.coownerLiveSession.findMany({
    where: { companyId, endedAt: null, lastBeatAt: { lt: cutoff } },
  });
  for (const session of stale) {
    await endLiveSession(companyId, session.id);
  }
}

export async function assertLiveMinutesAvailable(companyId: number) {
  await closeStaleSessions(companyId);
  const snapshot = await getLiveMinuteSnapshot(companyId);
  if (snapshot.exceeded) {
    throw new CoownerScopeError(
      'This month’s live call and meeting minutes are used up. Buy extra minutes to continue.',
      402
    );
  }
  return snapshot;
}

export async function startLiveSession(input: {
  companyId: number;
  userId: number;
  kind: 'call' | 'meeting';
  refId?: number | null;
}) {
  const snapshot = await assertLiveMinutesAvailable(input.companyId);
  const open = await prisma.coownerLiveSession.findFirst({
    where: {
      companyId: input.companyId,
      userId: input.userId,
      kind: input.kind,
      endedAt: null,
    },
    orderBy: { id: 'desc' },
  });
  if (open) {
    return { session: open, quota: snapshot };
  }
  const session = await prisma.coownerLiveSession.create({
    data: {
      companyId: input.companyId,
      userId: input.userId,
      kind: input.kind,
      refId: input.refId || null,
    },
  });
  return { session, quota: snapshot };
}

export async function heartbeatLiveSession(companyId: number, sessionId: number) {
  const session = await prisma.coownerLiveSession.findFirst({
    where: { id: sessionId, companyId, endedAt: null },
  });
  if (!session) throw new CoownerScopeError('Live session not found', 404);
  const elapsed = Math.max(0, Math.round((Date.now() - session.lastBeatAt.getTime()) / 1000));
  const delta = Math.min(HEARTBEAT_CAP_SECONDS, elapsed);
  const quota = delta > 0 ? await chargeCompanySeconds(companyId, delta) : await getLiveMinuteSnapshot(companyId);
  const updated = await prisma.coownerLiveSession.update({
    where: { id: session.id },
    data: {
      lastBeatAt: new Date(),
      seconds: { increment: delta },
      ...(quota.exceeded ? { endedAt: new Date() } : {}),
    },
  });
  return { session: updated, quota };
}

export async function endLiveSession(companyId: number, sessionId: number) {
  const session = await prisma.coownerLiveSession.findFirst({
    where: { id: sessionId, companyId },
  });
  if (!session) throw new CoownerScopeError('Live session not found', 404);
  if (session.endedAt) {
    return { session, quota: await getLiveMinuteSnapshot(companyId) };
  }
  const elapsed = Math.max(0, Math.round((Date.now() - session.lastBeatAt.getTime()) / 1000));
  const delta = Math.min(HEARTBEAT_CAP_SECONDS, elapsed);
  const quota = delta > 0 ? await chargeCompanySeconds(companyId, delta) : await getLiveMinuteSnapshot(companyId);
  const updated = await prisma.coownerLiveSession.update({
    where: { id: session.id },
    data: {
      endedAt: new Date(),
      lastBeatAt: new Date(),
      seconds: { increment: delta },
    },
  });
  return { session: updated, quota };
}

export async function creditPurchasedMinutes(input: {
  companyId: number;
  minutes: number;
  stripeSessionId: string;
}) {
  const minutes = Math.max(0, Math.floor(input.minutes || 0));
  if (!input.stripeSessionId || minutes <= 0) {
    throw new Error('Minute purchase is missing');
  }
  const existing = await prisma.coownerLiveMinutePurchase.findUnique({
    where: { stripeSessionId: input.stripeSessionId },
  });
  if (existing) return getLiveMinuteSnapshot(input.companyId);

  await prisma.$transaction(async (tx) => {
    await tx.coownerLiveMinutePurchase.create({
      data: {
        companyId: input.companyId,
        minutes,
        stripeSessionId: input.stripeSessionId,
        status: 'paid',
      },
    });
    await tx.company.update({
      where: { id: input.companyId },
      data: { aiLiveExtraSeconds: { increment: minutes * 60 } },
    });
  });
  return getLiveMinuteSnapshot(input.companyId);
}
