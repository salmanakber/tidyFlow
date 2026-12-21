const SENSITIVE = /\b(refund|invoice|payment|charge|complaint|legal|cancel|price|payroll)\b/i;

export function normalizeOutboundMessage(value: unknown): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

export function isSensitiveCommunication(message: string): boolean {
  return SENSITIVE.test(message);
}

export function missingCommunicationInfo(input: {
  recipientId?: number | null;
  message?: string | null;
}): string | null {
  if (!input.recipientId) return 'The recipient is missing';
  if (!normalizeOutboundMessage(input.message)) return 'The message text is missing';
  return null;
}
