import { collapseRepeatedSpeech } from './agent-switch';

// Deadlines are for reads only. A timed-out write must never be retried as a read.
export async function meetingRead<T>(work: PromiseLike<T>, ms = 2500): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Data is taking too long. Please try again shortly.')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function wantsDetail(text: string) {
  return /\b(details?|in depth|break ?down|explain|elaborate|expand|full list|tell me more|step by step)\b/i.test(text);
}

export function meetingReply(text: string, _detail = false) {
  const spoken = collapseRepeatedSpeech(text).trim();
  if (spoken.length <= 1800) return spoken;
  const clipped = spoken.slice(0, 1800);
  const breakAt = Math.max(clipped.lastIndexOf('. '), clipped.lastIndexOf('? '), clipped.lastIndexOf('! '));
  return (breakAt > 200 ? clipped.slice(0, breakAt + 1) : clipped).trim();
}

// Bound traversal before serialization, including a single huge note or record list.
export function meetingToolData(value: unknown): string {
  let remaining = 90;
  function compact(item: unknown, depth: number): unknown {
    if (--remaining < 0 || depth > 5) return '…';
    if (typeof item === 'string') return item.slice(0, 180);
    if (item instanceof Date) return item.toISOString();
    if (Array.isArray(item)) return item.slice(0, 3).map(row => compact(row, depth + 1));
    if (!item || typeof item !== 'object') return item;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(item).slice(0, 12)) {
      if (key === 'undoPayload' || key === 'dataUsed') continue;
      result[key] = compact((item as Record<string, unknown>)[key], depth + 1);
    }
    return result;
  }
  const data = JSON.stringify(compact(value, 0)) || '';
  return data.length > 1200 ? `${data.slice(0, 1180)}… [partial]` : data;
}
