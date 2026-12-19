export type LocalClock = {
  dateKey: string;
  hour: number;
  minute: number;
  hhmm: string;
};

export function companyLocalClock(timezone: string, now = new Date()): LocalClock {
  const zone = timezone && timezone.trim() ? timezone.trim() : 'UTC';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (type: string) => parts.find((part) => part.type === type)?.value || '00';
    const hour = Number(get('hour'));
    const minute = Number(get('minute'));
    return {
      dateKey: `${get('year')}-${get('month')}-${get('day')}`,
      hour: Number.isFinite(hour) ? hour : 0,
      minute: Number.isFinite(minute) ? minute : 0,
      hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
  } catch {
    return companyLocalClock('UTC', now);
  }
}

export function dateOnlyUtc(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

export function parseHhMm(value: string, fallback: string): string {
  const raw = String(value || '').trim();
  return /^\d{2}:\d{2}$/.test(raw) ? raw : fallback;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((part) => Number(part));
  return (h || 0) * 60 + (m || 0);
}

/** Quiet hours may wrap midnight, e.g. 21:00–07:00. */
export function isInQuietHours(nowHhMm: string, start: string, end: string): boolean {
  const now = minutesOf(parseHhMm(nowHhMm, '00:00'));
  const from = minutesOf(parseHhMm(start, '21:00'));
  const to = minutesOf(parseHhMm(end, '07:00'));
  if (from === to) return false;
  if (from < to) return now >= from && now < to;
  return now >= from || now < to;
}
