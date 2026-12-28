export type SalaryType = 'hourly' | 'monthly' | 'per_visit';
export type VerificationStatus = 'verified' | 'location_mismatch' | 'unverified';

export function normalizeSalaryType(value: unknown): SalaryType | null {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'hourly' || raw === 'monthly' || raw === 'per_visit') return raw;
  return null;
}

export function hidesJobTimer(salaryType: unknown): boolean {
  const st = normalizeSalaryType(salaryType);
  return st === 'monthly' || st === 'per_visit';
}

export function verificationStatusFromGeofence(
  hasCoordinates: boolean,
  withinGeofence: boolean | null | undefined
): VerificationStatus {
  if (!hasCoordinates || withinGeofence == null) return 'unverified';
  return withinGeofence ? 'verified' : 'location_mismatch';
}

export function verificationLabel(status: VerificationStatus | string | null | undefined): string {
  if (status === 'verified') return 'Verified';
  if (status === 'location_mismatch') return 'Location Mismatch';
  return 'Unverified';
}

export function computeVisitEarning(rate: number | null | undefined): number | null {
  if (rate == null || !Number.isFinite(rate) || rate < 0) return null;
  return Math.round(rate * 100) / 100;
}

export function durationMinutesBetween(startedAt: Date, endedAt: Date): number {
  const mins = Math.round((endedAt.getTime() - startedAt.getTime()) / 60000);
  return Math.max(1, mins);
}

export function elapsedWorkSeconds(input: {
  startedAt: string;
  endedAt?: string | null;
  totalBreakMinutes?: number;
  onBreak?: boolean;
  breakStartedAt?: string | null;
  nowMs?: number;
}): number {
  const now = input.nowMs ?? Date.now();
  const end = input.endedAt ? new Date(input.endedAt).getTime() : now;
  let breakMs = (input.totalBreakMinutes || 0) * 60000;
  if (input.onBreak && input.breakStartedAt) {
    breakMs += now - new Date(input.breakStartedAt).getTime();
  }
  return Math.max(0, Math.floor((end - new Date(input.startedAt).getTime() - breakMs) / 1000));
}
