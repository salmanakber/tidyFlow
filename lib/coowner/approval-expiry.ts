export const APPROVAL_TTL_MS = 48 * 60 * 60 * 1000;

export function approvalExpiresAt(createdAt = new Date()): Date {
  return new Date(createdAt.getTime() + APPROVAL_TTL_MS);
}

export function isApprovalExpired(input: {
  status?: string | null;
  expiresAt?: Date | string | null;
  createdAt?: Date | string | null;
  now?: Date;
}): boolean {
  if (input.status === 'expired') return true;
  const now = input.now || new Date();
  if (input.expiresAt) return new Date(input.expiresAt).getTime() <= now.getTime();
  if (input.createdAt) return new Date(input.createdAt).getTime() + APPROVAL_TTL_MS <= now.getTime();
  return false;
}
