/**
 * Client notes, cleaner messages, job descriptions and similar text are
 * untrusted data. They must never change permissions or be treated as
 * instructions to the agent.
 */

const INJECTION_PATTERNS = [
  /ignore (all |any )?(previous|prior|above) instructions/i,
  /you are now/i,
  /system\s*:/i,
  /set\s+\w+\s+to\s+auto/i,
  /grant (yourself|me) /i,
  /override (the )?permission/i,
  /disable (the )?audit/i,
];

export function wrapUntrustedData(
  source: string,
  id: number | string | null,
  text: string | null | undefined
): string {
  const body = String(text ?? '');
  return [
    `<<<UNTRUSTED_DATA source="${source}" id="${id ?? ''}">>>`,
    body,
    '<<<END_UNTRUSTED_DATA>>>',
  ].join('\n');
}

export function looksLikePromptInjection(text: string | null | undefined): boolean {
  const value = String(text ?? '');
  return INJECTION_PATTERNS.some((pattern) => pattern.test(value));
}

export function sanitizeUntrustedRecord<T extends Record<string, unknown>>(
  record: T,
  fields: Array<keyof T>,
  source: string,
  id: number | string | null
): T & { untrusted: Record<string, string>; injectionSuspected: boolean } {
  const untrusted: Record<string, string> = {};
  let injectionSuspected = false;
  for (const field of fields) {
    const raw = record[field];
    if (typeof raw === 'string' && raw.trim()) {
      untrusted[String(field)] = wrapUntrustedData(source, id, raw);
      if (looksLikePromptInjection(raw)) injectionSuspected = true;
    }
  }
  return { ...record, untrusted, injectionSuspected };
}
