import { createHash } from 'crypto';
import { isReadRisk } from './budget';

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    next[key] = stableValue((value as Record<string, unknown>)[key]);
  }
  return next;
}

export function actionIdempotencyKey(input: {
  companyId: number;
  toolName: string;
  args: Record<string, unknown>;
  risk?: string;
}): string | null {
  if (input.risk && isReadRisk(input.risk)) return null;
  const payload = JSON.stringify({
    companyId: input.companyId,
    tool: input.toolName,
    args: stableValue(input.args),
  });
  return createHash('sha256').update(payload).digest('hex');
}

export function isInterruptedFailure(summary?: string | null): boolean {
  return String(summary || '').startsWith('Interrupted after the action started');
}
