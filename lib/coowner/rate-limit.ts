type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function checkCoownerRateLimit(input: {
  userId: number;
  companyId: number;
  limitPerHour: number;
  bucket?: 'voice-maintenance';
  now?: number;
}): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = input.now ?? Date.now();
  const key = `${input.companyId}:${input.userId}:${input.bucket ?? 'turn'}`;
  const windowMs = 60 * 60 * 1000;
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, input.limitPerHour - 1), retryAfterSec: 0 };
  }
  if (current.count >= input.limitPerHour) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  current.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, input.limitPerHour - current.count),
    retryAfterSec: 0,
  };
}

const emailBuckets = new Map<string, Bucket>();

export function checkReportEmailLimit(input: {
  userId: number;
  companyId: number;
  limitPerHour?: number;
  now?: number;
}): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = input.now ?? Date.now();
  const limit = input.limitPerHour ?? 3;
  const key = `${input.companyId}:${input.userId}`;
  const windowMs = 60 * 60 * 1000;
  const current = emailBuckets.get(key);
  if (!current || current.resetAt <= now) {
    emailBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSec: 0 };
  }
  if (current.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  current.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - current.count),
    retryAfterSec: 0,
  };
}

export function resetCoownerRateLimitForTests() {
  buckets.clear();
  emailBuckets.clear();
}
