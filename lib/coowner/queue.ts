import prisma from '@/lib/prisma';
import { isPrismaUniqueConflict } from './company-settings';
import { requireCompanyId } from './scope';
import {
  JOB_LEASE_MS,
  cycleDedupeKey,
  isJobClaimable,
  nextRetryAt,
  pickFairJobs,
  shouldDeadLetter,
} from './queue-policy';

export async function enqueueCompanyCycle(companyId: number, now = new Date()) {
  const scoped = requireCompanyId(companyId);
  const dedupeKey = cycleDedupeKey(scoped, now);
  const existing = await prisma.coownerJob.findUnique({
    where: { companyId_dedupeKey: { companyId: scoped, dedupeKey } },
  });
  if (existing) {
    if (existing.status === 'done' || existing.status === 'dead') return existing;
    if (existing.status === 'failed' && existing.runAfter.getTime() <= now.getTime()) {
      return prisma.coownerJob.update({
        where: { id: existing.id },
        data: { status: 'queued', runAfter: now, lockedBy: null, lockedUntil: null },
      });
    }
    return existing;
  }
  try {
    return await prisma.coownerJob.create({
      data: {
        companyId: scoped,
        kind: 'company_cycle',
        dedupeKey,
        status: 'queued',
        runAfter: now,
      },
    });
  } catch (error) {
    if (!isPrismaUniqueConflict(error)) throw error;
    return prisma.coownerJob.findUnique({
      where: { companyId_dedupeKey: { companyId: scoped, dedupeKey } },
    });
  }
}

export async function enqueueEnabledCompanyCycles(now = new Date()) {
  const companies = await prisma.company.findMany({
    where: { aiCoownerEnabled: true },
    select: { id: true },
  });
  let queued = 0;
  for (const company of companies) {
    const job = await enqueueCompanyCycle(company.id, now);
    if (job && (job.status === 'queued' || job.status === 'failed')) queued += 1;
  }
  return { companies: companies.length, queued };
}

export async function recoverStaleJobs(now = new Date()) {
  const stale = await prisma.coownerJob.findMany({
    where: { status: 'running', lockedUntil: { lte: now } },
    take: 50,
  });
  for (const job of stale) {
    const attempts = job.attempts;
    await prisma.coownerJob.update({
      where: { id: job.id },
      data: {
        status: shouldDeadLetter(attempts, job.maxAttempts) ? 'dead' : 'queued',
        lockedBy: null,
        lockedUntil: null,
        lastError: job.lastError || 'Recovered after an interrupted run',
        runAfter: now,
      },
    });
  }
  return stale.length;
}

export async function claimFairJobs(workerId: string, now = new Date()) {
  const candidates = await prisma.coownerJob.findMany({
    where: {
      OR: [
        { status: { in: ['queued', 'failed'] }, runAfter: { lte: now } },
        { status: 'running', lockedUntil: { lte: now } },
      ],
    },
    orderBy: [{ runAfter: 'asc' }, { id: 'asc' }],
    take: 80,
  });
  const claimable = candidates.filter((job) => isJobClaimable(job, now));
  const picked = pickFairJobs(claimable);
  const claimed = [];
  for (const job of picked) {
    const lockedUntil = new Date(now.getTime() + JOB_LEASE_MS);
    const updated = await prisma.coownerJob.updateMany({
      where: {
        id: job.id,
        OR: [
          { status: { in: ['queued', 'failed'] }, runAfter: { lte: now } },
          { status: 'running', lockedUntil: { lte: now } },
        ],
      },
      data: {
        status: 'running',
        lockedBy: workerId,
        lockedUntil,
        startedAt: now,
        attempts: { increment: 1 },
      },
    });
    if (updated.count === 1) {
      const row = await prisma.coownerJob.findUnique({ where: { id: job.id } });
      if (row) claimed.push(row);
    }
  }
  return claimed;
}

export async function renewJobLease(jobId: number, workerId: string, now = new Date()) {
  await prisma.coownerJob.updateMany({
    where: { id: jobId, lockedBy: workerId, status: 'running' },
    data: { lockedUntil: new Date(now.getTime() + JOB_LEASE_MS) },
  });
}

export async function recoverStuckWork(now = new Date()) {
  const planningCutoff = new Date(now.getTime() - 10 * 60 * 1000);
  const runningCutoff = new Date(now.getTime() - 30 * 60 * 1000);
  const planning = await prisma.coownerWorkItem.updateMany({
    where: { status: 'planning', updatedAt: { lte: planningCutoff } },
    data: {
      status: 'pending',
      decisionNote: 'Recovered after an interrupted planning step',
    },
  });
  const running = await prisma.coownerWorkItem.updateMany({
    where: {
      status: 'in_progress',
      verifyAfter: null,
      updatedAt: { lte: runningCutoff },
    },
    data: {
      status: 'pending',
      decisionNote: 'Recovered after work was left unfinished',
    },
  });
  const waiting = await prisma.coownerWorkItem.updateMany({
    where: { status: 'waiting_collab', updatedAt: { lte: runningCutoff } },
    data: {
      status: 'pending',
      decisionNote: 'Recovered after collaboration did not finish',
    },
  });
  return planning.count + running.count + waiting.count;
}

export async function finishJob(jobId: number, workerId: string) {
  await prisma.coownerJob.updateMany({
    where: { id: jobId, lockedBy: workerId },
    data: {
      status: 'done',
      lockedBy: null,
      lockedUntil: null,
      finishedAt: new Date(),
      lastError: null,
    },
  });
}

export async function failJob(job: { id: number; attempts: number; maxAttempts: number }, workerId: string, error: unknown) {
  const message = error instanceof Error ? error.message : 'Job failed';
  const dead = shouldDeadLetter(job.attempts, job.maxAttempts);
  await prisma.coownerJob.updateMany({
    where: { id: job.id, lockedBy: workerId },
    data: {
      status: dead ? 'dead' : 'failed',
      lockedBy: null,
      lockedUntil: null,
      lastError: message.slice(0, 1000),
      runAfter: dead ? new Date() : nextRetryAt(job.attempts),
      finishedAt: dead ? new Date() : null,
    },
  });
}
