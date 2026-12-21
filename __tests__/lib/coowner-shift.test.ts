import { actionAlreadyOpen, pickRoleAgent, roleForAlertKind } from '@/lib/coowner/shift';
import { coordinatorOpenLine, formatOpeningReport } from '@/lib/coowner/meeting-report';
import { CAPABILITY_CATALOG } from '@/lib/coowner/capabilities';

const agents = [
  { id: 1, role: 'operations', status: 'active' },
  { id: 2, role: 'finance', status: 'active' },
  { id: 3, role: 'dispatcher', status: 'active' },
  { id: 4, role: 'hr', status: 'paused' },
];

describe('AI Workforce background work and meeting reports', () => {
  it('assigns background work to the matching role', () => {
    expect(roleForAlertKind('overdue_invoice')).toBe('finance');
    expect(roleForAlertKind('unassigned_soon')).toBe('dispatcher');
    expect(pickRoleAgent(agents, 'finance')?.id).toBe(2);
    expect(pickRoleAgent(agents, 'hr')?.id).toBe(1);
  });

  it('does not repeat an action that is already waiting or recently done', () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    expect(
      actionAlreadyOpen({
        pending: [{ toolName: 'assign_cleaner', args: { taskId: 9 } }],
        recent: [],
        toolName: 'assign_cleaner',
        entityId: 9,
        now,
      })
    ).toBe(true);
    expect(
      actionAlreadyOpen({
        pending: [],
        recent: [{ toolName: 'assign_cleaner', args: { taskId: 9 }, status: 'executed', createdAt: now }],
        toolName: 'assign_cleaner',
        entityId: 9,
        now,
      })
    ).toBe(true);
    expect(
      actionAlreadyOpen({
        pending: [],
        recent: [],
        toolName: 'assign_cleaner',
        entityId: 9,
        now,
      })
    ).toBe(false);
  });

  it('reports only recorded work and does not invent completed actions', () => {
    const empty = formatOpeningReport({
      agentName: 'Nia',
      role: 'finance',
      completed: [],
      pending: [],
      blockers: [],
      approvals: ['Send invoice 12'],
      recommendations: [],
    });
    expect(empty).toContain('no new completed actions');
    expect(empty).toContain('Waiting for you: Send invoice 12');
    expect(empty).not.toContain('Completed:');
    expect(coordinatorOpenLine('Aria', 'operations')).toContain('opening the meeting');
  });

  it('groups permissions around the work owners actually control', () => {
    const groups = new Set(CAPABILITY_CATALOG.map((row) => row.group));
    expect(groups.has('View company data')).toBe(true);
    expect(groups.has('Jobs and schedule')).toBe(true);
    expect(groups.has('Money')).toBe(true);
    expect(CAPABILITY_CATALOG.find((row) => row.key === 'invoicing.send')?.highRisk).toBe(true);
    expect(CAPABILITY_CATALOG.find((row) => row.key === 'jobs.write')?.label).toMatch(/reschedule/i);
  });
});
