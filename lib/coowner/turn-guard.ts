export type StoredTurnEvent = { type: string; [key: string]: unknown };

type StoredTurn = {
  status: 'running' | 'done';
  events: StoredTurnEvent[];
  tokensIn: number;
  tokensOut: number;
  modelCalls: number;
};

const turns = new Map<string, StoredTurn>();
const locks = new Set<string>();

function key(companyId: number, clientMessageId: string, scope = '') {
  return `${companyId}:${scope}:${clientMessageId}`;
}

export function beginIdempotentTurn(
  companyId: number,
  clientMessageId: string | null | undefined,
  scope = ''
): {
  replay: StoredTurnEvent[] | null;
  duplicate: boolean;
} {
  const id = String(clientMessageId || '').trim();
  if (!id) return { replay: null, duplicate: false };
  const existing = turns.get(key(companyId, id, scope));
  if (!existing) {
    turns.set(key(companyId, id, scope), { status: 'running', events: [], tokensIn: 0, tokensOut: 0, modelCalls: 0 });
    return { replay: null, duplicate: false };
  }
  return { replay: existing.events, duplicate: true };
}

export function recordTurnEvent(
  companyId: number,
  clientMessageId: string | null | undefined,
  event: StoredTurnEvent,
  scope = ''
) {
  const id = String(clientMessageId || '').trim();
  if (!id) return;
  const turn = turns.get(key(companyId, id, scope));
  if (turn) turn.events.push(event);
}

export function finishIdempotentTurn(
  companyId: number,
  clientMessageId: string | null | undefined,
  usage?: { tokensIn?: number; tokensOut?: number; modelCalls?: number },
  scope = ''
) {
  const id = String(clientMessageId || '').trim();
  if (!id) return;
  const turn = turns.get(key(companyId, id, scope));
  if (!turn) return;
  turn.status = 'done';
  turn.tokensIn = usage?.tokensIn || 0;
  turn.tokensOut = usage?.tokensOut || 0;
  turn.modelCalls = usage?.modelCalls || 0;
}

export function acquireTurnLock(scope: string): boolean {
  if (locks.has(scope)) return false;
  locks.add(scope);
  return true;
}

export function releaseTurnLock(scope: string) {
  locks.delete(scope);
}

export function resetTurnGuardForTests() {
  turns.clear();
  locks.clear();
}

export function compactToolResult(value: unknown): unknown {
  if (Array.isArray(value)) return value.slice(0, 10).map(compactToolResult);
  if (!value || typeof value !== 'object') return value;
  const next: Record<string, unknown> = {};
  for (const [name, child] of Object.entries(value as Record<string, unknown>)) {
    next[name] = compactToolResult(child);
  }
  return next;
}

export function toolsForIntent<T extends { name: string }>(text: string, tools: T[]): T[] {
  const spoken = String(text || '').toLowerCase();
  const wanted = new Set<string>();
  if (/\b(invoice|revenue|bill|overdue|payroll)\b/.test(spoken)) {
    wanted.add('get_revenue_summary');
    wanted.add('get_business_summary');
  }
  if (/\b(job|late|today|assign|unassigned|shift)\b/.test(spoken)) {
    wanted.add('get_todays_overview');
    wanted.add('list_jobs');
    wanted.add('list_cleaners_and_status');
  }
  if (/\b(customer|client|complaint|booking)\b/.test(spoken)) {
    wanted.add('list_clients');
    wanted.add('list_booking_requests');
    wanted.add('list_open_issues');
  }
  if (/\b(suppl)/.test(spoken)) wanted.add('get_workspace_snapshot');
  if (!wanted.size) return tools.slice(0, 6);
  const filtered = tools.filter((tool) => wanted.has(tool.name) || tool.name === 'get_workspace_snapshot');
  return filtered.length ? filtered : tools.slice(0, 6);
}
