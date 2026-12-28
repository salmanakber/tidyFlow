import {
  computeVisitEarning,
  durationMinutesBetween,
  elapsedWorkSeconds,
  hidesJobTimer,
  normalizeSalaryType,
  verificationStatusFromGeofence,
} from '@/lib/compensation';
import { calcBasePay } from '@/lib/payroll-rules';

describe('compensation helpers', () => {
  it('keeps monthly and hourly types and accepts per_visit', () => {
    expect(normalizeSalaryType('hourly')).toBe('hourly');
    expect(normalizeSalaryType('monthly')).toBe('monthly');
    expect(normalizeSalaryType('per_visit')).toBe('per_visit');
    expect(normalizeSalaryType('contractor')).toBeNull();
  });

  it('hides the hourly timer for monthly and per-visit cleaners only', () => {
    expect(hidesJobTimer('hourly')).toBe(false);
    expect(hidesJobTimer('monthly')).toBe(true);
    expect(hidesJobTimer('per_visit')).toBe(true);
  });

  it('maps geofence results to verification statuses without rejecting hours', () => {
    expect(verificationStatusFromGeofence(true, true)).toBe('verified');
    expect(verificationStatusFromGeofence(true, false)).toBe('location_mismatch');
    expect(verificationStatusFromGeofence(false, true)).toBe('unverified');
    expect(verificationStatusFromGeofence(true, null)).toBe('unverified');
  });

  it('computes a stable per-visit earning from the snapshotted rate', () => {
    expect(computeVisitEarning(35)).toBe(35);
    expect(computeVisitEarning(35.456)).toBe(35.46);
    expect(computeVisitEarning(null)).toBeNull();
  });

  it('recovers elapsed work time from timestamps rather than a running counter', () => {
    const startedAt = '2026-12-28T08:00:00.000Z';
    const nowMs = new Date('2026-12-28T09:30:00.000Z').getTime();
    expect(
      elapsedWorkSeconds({
        startedAt,
        totalBreakMinutes: 10,
        nowMs,
      })
    ).toBe(80 * 60);
  });

  it('uses per-visit totals as base pay without changing hourly or fixed calculations', () => {
    expect(
      calcBasePay({
        payrollType: 'hourly',
        hoursWorked: 10,
        hourlyRate: 15,
        fixedSalary: null,
        companyId: 1,
      })
    ).toBe(150);
    expect(
      calcBasePay({
        payrollType: 'fixed',
        hoursWorked: null,
        hourlyRate: null,
        fixedSalary: 2400,
        companyId: 1,
      })
    ).toBe(2400);
    expect(
      calcBasePay({
        payrollType: 'per_visit',
        hoursWorked: 3,
        hourlyRate: null,
        fixedSalary: 105,
        companyId: 1,
      })
    ).toBe(105);
  });

  it('requires a positive manual duration window', () => {
    expect(
      durationMinutesBetween(
        new Date('2026-12-28T08:00:00.000Z'),
        new Date('2026-12-28T10:00:00.000Z')
      )
    ).toBe(120);
  });
});
