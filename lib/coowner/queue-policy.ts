export const JOB_LEASE_MS = 90_000;
export const WORKER_LEASE_MS = 120_000;
export const LEASE_RENEW_MS = 30_000;
export const MAX_JOBS_PER_PASS = 8;
export const MAX_COMPANIES_PER_PASS = 8;

export type ClaimableJob = {
  id: number;
  companyId: number;
  status: string;
  runAfter: Date;
  lockedUntil: Date | null;
  attempts: number;
  maxAttempts: number;
};

export function isJobClaimable(job: ClaimableJob, now = new Date()): boolean {
  if (job.status === 'queued' || job.status === 'failed') {
    return job.runAfter.getTime() <= now.getTime();
  }
  if (job.status === 'running') {
    return Boolean(job.lockedUntil && job.lockedUntil.getTime() <= now.getTime());
  }
  return false;
}

export function nextRetryAt(attempts: number, now = new Date()): Date {
  const minutes = Math.min(60, Math.max(1, 2 ** Math.max(0, attempts - 1)));
  return new Date(now.getTime() + minutes * 60 * 1000);
}

export function shouldDeadLetter(attempts: number, maxAttempts: number): boolean {
  return attempts >= maxAttempts;
}

export function pickFairJobs<T extends { id: number; companyId: number }>(
  jobs: T[],
  limit = MAX_JOBS_PER_PASS,
  companyLimit = MAX_COMPANIES_PER_PASS
): T[] {
  const picked: T[] = [];
  const seen = new Set<number>();
  for (const job of jobs) {
    if (picked.length >= limit || seen.size >= companyLimit) break;
    if (seen.has(job.companyId)) continue;
    seen.add(job.companyId);
    picked.push(job);
  }
  if (picked.length >= limit) return picked;
  for (const job of jobs) {
    if (picked.length >= limit) break;
    if (picked.some((row) => row.id === job.id)) continue;
    picked.push(job);
  }
  return picked;
}

export function cycleDedupeKey(companyId: number, now = new Date()): string {
  const bucket = Math.floor(now.getTime() / (10 * 60 * 1000));
  return `cycle:${companyId}:${bucket}`;
}
