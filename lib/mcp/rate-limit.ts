type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function hit(key: string, limit: number, now: number): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const windowMs = 60 * 60 * 1000;
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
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
  return { allowed: true, remaining: Math.max(0, limit - current.count), retryAfterSec: 0 };
}

export function checkMcpRateLimit(input: {
  userId: number;
  companyId: number;
  limitPerHour: number;
  now?: number;
}) {
  return hit(`mcp:${input.companyId}:${input.userId}`, input.limitPerHour, input.now ?? Date.now());
}

export function checkMcpSmsLimit(input: {
  userId: number;
  companyId: number;
  limitPerHour: number;
  now?: number;
}) {
  return hit(`mcp-sms:${input.companyId}:${input.userId}`, input.limitPerHour, input.now ?? Date.now());
}

export function resetMcpRateLimitForTests() {
  buckets.clear();
}
