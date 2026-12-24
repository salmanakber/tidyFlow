export type ChannelResult = {
  channel: 'inApp' | 'email' | 'sms';
  attempted: boolean;
  ok: boolean;
  userId?: number;
};

export function summarizeDelivery(results: ChannelResult[]): {
  status: 'delivered' | 'partial' | 'failed' | 'pending';
  delivered: boolean;
} {
  const attempted = results.filter((row) => row.attempted);
  if (!attempted.length) return { status: 'pending', delivered: false };
  const ok = attempted.filter((row) => row.ok);
  if (ok.length === attempted.length) return { status: 'delivered', delivered: true };
  if (ok.length > 0) return { status: 'partial', delivered: false };
  return { status: 'failed', delivered: false };
}

export function shouldRetryNotice(status: string, attempts: number): boolean {
  return (status === 'failed' || status === 'partial') && attempts < 4;
}

export function noticeRetryDue(
  notice: { status: string; attempts: number; nextRetryAt: Date | null },
  now = new Date()
): boolean {
  if (notice.status === 'pending') {
    return !notice.nextRetryAt || notice.nextRetryAt.getTime() <= now.getTime();
  }
  if (notice.status !== 'failed' && notice.status !== 'partial') return false;
  if (!shouldRetryNotice(notice.status, notice.attempts)) return false;
  return Boolean(notice.nextRetryAt && notice.nextRetryAt.getTime() <= now.getTime());
}

function channelKey(row: ChannelResult): string {
  return `${row.channel}:${row.userId || 0}`;
}

export function channelAlreadyDelivered(
  previous: ChannelResult[] | null | undefined,
  channel: ChannelResult['channel'],
  userId?: number
): boolean {
  return Boolean(
    previous?.some(
      (row) =>
        row.channel === channel &&
        row.ok &&
        (row.userId == null || userId == null || row.userId === userId)
    )
  );
}

export function mergeChannelResults(previous: ChannelResult[] | null | undefined, next: ChannelResult[]): ChannelResult[] {
  const merged = new Map<string, ChannelResult>();
  for (const row of previous || []) merged.set(channelKey(row), row);
  for (const row of next) {
    const prior = merged.get(channelKey(row));
    if (prior?.ok) continue;
    merged.set(channelKey(row), row);
  }
  return [...merged.values()];
}
