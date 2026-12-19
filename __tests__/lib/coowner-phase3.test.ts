import { evaluateAlertRules, type AlertSnapshot } from '@/lib/coowner/alerts';
import { fallbackNarrative, type BriefingStats } from '@/lib/coowner/briefing';
import { companyLocalClock, isInQuietHours } from '@/lib/coowner/time';

const stats: BriefingStats = {
  date: '2026-12-19',
  timezone: 'UTC',
  jobsToday: 4,
  completed: 1,
  inProgress: 1,
  unassigned: 1,
  late: 1,
  missingPhotos: 1,
  openIssues: 2,
  lowSupplies: 1,
  revenuePaidCents: 12000,
};

function snapshot(partial: Partial<AlertSnapshot> = {}): AlertSnapshot {
  return {
    now: new Date('2026-12-19T12:00:00.000Z'),
    dateKey: '2026-12-19',
    graceMinutes: 15,
    tasks: [],
    supplies: [],
    complaints: [],
    ...partial,
  };
}

describe('phase 3 briefing and alerts', () => {
  it('treats overnight quiet hours as wrapping midnight', () => {
    expect(isInQuietHours('22:30', '21:00', '07:00')).toBe(true);
    expect(isInQuietHours('06:59', '21:00', '07:00')).toBe(true);
    expect(isInQuietHours('07:00', '21:00', '07:00')).toBe(false);
    expect(isInQuietHours('12:00', '21:00', '07:00')).toBe(false);
  });

  it('reads a company-local calendar date', () => {
    const clock = companyLocalClock('UTC', new Date('2026-12-19T23:30:00.000Z'));
    expect(clock.dateKey).toBe('2026-12-19');
    expect(clock.hour).toBe(23);
  });

  it('builds a fallback briefing from SQL stats only', () => {
    const text = fallbackNarrative(stats);
    expect(text).toContain('4 jobs');
    expect(text).toContain('1 look late');
    expect(text).toContain('2 issues');
  });

  it('fires late clock-in, overdue, photos, unassigned, supply and complaint rules', () => {
    const drafts = evaluateAlertRules(
      snapshot({
        tasks: [
          {
            id: 11,
            title: 'Late start',
            status: 'ASSIGNED',
            scheduledDate: new Date('2026-12-19T11:00:00.000Z'),
            assignedUserId: 5,
            estimatedDurationMinutes: 60,
            startedAt: null,
            assignmentStartedAt: null,
            photoCount: 0,
          },
          {
            id: 12,
            title: 'Overdue clean',
            status: 'IN_PROGRESS',
            scheduledDate: new Date('2026-12-19T09:00:00.000Z'),
            assignedUserId: 5,
            estimatedDurationMinutes: 60,
            startedAt: new Date('2026-12-19T09:05:00.000Z'),
            assignmentStartedAt: new Date('2026-12-19T09:05:00.000Z'),
            photoCount: 0,
          },
          {
            id: 13,
            title: 'Needs photos',
            status: 'COMPLETED',
            scheduledDate: new Date('2026-12-19T08:00:00.000Z'),
            assignedUserId: 5,
            estimatedDurationMinutes: 60,
            startedAt: new Date('2026-12-19T08:00:00.000Z'),
            assignmentStartedAt: new Date('2026-12-19T08:00:00.000Z'),
            photoCount: 0,
          },
          {
            id: 14,
            title: 'Open tomorrow',
            status: 'PLANNED',
            scheduledDate: new Date('2026-12-20T08:00:00.000Z'),
            assignedUserId: null,
            estimatedDurationMinutes: 60,
            startedAt: null,
            assignmentStartedAt: null,
            photoCount: 0,
          },
        ],
        supplies: [{ id: 3, name: 'Bleach', currentStock: 1, minStock: 4 }],
        complaints: [{ id: 9, taskId: 13, createdAt: new Date('2026-12-19T10:00:00.000Z') }],
      })
    );

    expect(drafts.map((row) => row.kind).sort()).toEqual(
      [
        'late_clock_in',
        'low_supply',
        'missing_photos',
        'new_complaint',
        'overdue_job',
        'unassigned_soon',
      ].sort()
    );
  });

  it('does not fire a clock-in alert inside the grace window', () => {
    const drafts = evaluateAlertRules(
      snapshot({
        tasks: [
          {
            id: 21,
            title: 'Just started',
            status: 'ASSIGNED',
            scheduledDate: new Date('2026-12-19T11:50:00.000Z'),
            assignedUserId: 5,
            estimatedDurationMinutes: 60,
            startedAt: null,
            assignmentStartedAt: null,
            photoCount: 0,
          },
        ],
      })
    );
    expect(drafts.some((row) => row.kind === 'late_clock_in')).toBe(false);
  });
});
