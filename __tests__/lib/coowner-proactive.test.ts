import { planUnassignedAction } from '@/lib/coowner/assignment-plan';
import { authorize } from '@/lib/coowner/authorize';
import { evaluateBudget } from '@/lib/coowner/budget';
import { executeTool } from '@/lib/coowner/execute-tool';
import { coordinatorGreeting, formatOpeningReport, groupCountedPhrases } from '@/lib/coowner/meeting-report';
import { extractMeetingOutcomes } from '@/lib/coowner/meeting-outcomes';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';
import { nameMatchScore, vocabularyForAgents } from '@/lib/coowner/name-aliases';
import { pickCoordinator, routeOwnerTurn } from '@/lib/coowner/route-turn';
import type { CoownerAgentRecord, CoownerPermissionRecord } from '@/lib/coowner/types';

const agents = [
  { id: 1, name: 'Salman', role: 'insights', status: 'active' },
  { id: 2, name: 'Jani', role: 'dispatcher', status: 'active' },
  { id: 3, name: 'Arman', role: 'customer_care', status: 'active' },
];

const agent: CoownerAgentRecord = {
  id: 7,
  companyId: 1,
  name: 'Jani',
  role: 'dispatcher',
  status: 'active',
  monthlyBudgetCents: 500,
  monthlyCreditLimit: 10000,
  authorityPreset: 'balanced',
};

const healthy = evaluateBudget({
  creditsUsed: 100,
  creditLimit: 10000,
  costCentsUsed: 1,
  budgetCents: 500,
});

function perms(mode: string): CoownerPermissionRecord[] {
  return [{ capability: 'scheduling.assign', mode }];
}

function seedRuntime(mode: 'ask' | 'auto' | 'off') {
  return createMemoryRuntime({
    companies: [{ id: 1, aiCoownerEnabled: true }],
    agents: [agent],
    permissions: [
      { agentId: 7, companyId: 1, capability: 'jobs.read', mode: 'auto' },
      { agentId: 7, companyId: 1, capability: 'scheduling.assign', mode },
    ],
    tasks: [{ id: 52, companyId: 1, propertyId: 3, title: 'Testing jo', status: 'PLANNED', assignedUserId: null }],
    cleaners: [{ id: 9, companyId: 1, firstName: 'Kahshan', lastName: 'Bai', isActive: true }],
    properties: [{ id: 3, companyId: 1, address: '12 High St' }],
  });
}

describe('meeting join, names, and reports', () => {
  it('lets only the coordinator speak on join', () => {
    expect(pickCoordinator(agents)?.name).toBe('Salman');
    expect(routeOwnerTurn({ agents, text: 'Joined the meeting', kickoff: true })).toEqual({
      mode: 'direct',
      agentIds: [1],
      modelCalls: 0,
    });
  });

  it('matches Johnny to Jani and keeps vocabulary aliases', () => {
    expect(nameMatchScore('Johnny', 'Jani')).toBeGreaterThanOrEqual(0.78);
    expect(routeOwnerTurn({ agents, text: 'Okay good Johnny, tell me how it is going' }).agentIds).toEqual([2]);
    expect(vocabularyForAgents(['Jani'])).toEqual(expect.arrayContaining(['Jani', 'johnny']));
  });

  it('greets without a report and groups duplicate job titles', () => {
    expect(coordinatorGreeting('Salman')).toBe('Hi Salman, good to see you. What would you like to check today?');
    expect(groupCountedPhrases(['Testing jo is unassigned', 'Testing jo is unassigned', 'Testing jo is unassigned'])).toEqual([
      '3 jobs named Testing jo are unassigned',
    ]);
    const report = formatOpeningReport({
      agentName: 'Jani',
      role: 'dispatcher',
      completed: [],
      pending: ['Testing jo is unassigned', 'Testing jo is unassigned', 'Testing jo is unassigned'],
      blockers: [],
      approvals: [],
      recommendations: ['review Testing jo is unassigned'],
    });
    expect(report).toContain('3 jobs named Testing jo are unassigned');
    expect(report).not.toContain('Jani,');
  });

  it('uses a short check-in summary when a meeting has no decisions', () => {
    const outcomes = extractMeetingOutcomes([
      { speakerKind: 'agent', content: 'Hi Salman, good to see you. What would you like to check today?' },
      { speakerKind: 'owner', content: 'Thanks' },
    ]);
    expect(outcomes.summary).toBe('Short check-in, no decisions');
    const asked = extractMeetingOutcomes([
      { speakerKind: 'agent', content: 'Hi Amjad, good to see you. What would you like to check today?' },
      { speakerKind: 'owner', content: 'Aria, what happened today?' },
      { speakerKind: 'agent', content: 'Today has no jobs on the board, and one invoice is overdue.' },
    ]);
    expect(asked.summary).toContain('what happened today');
    expect(asked.summary).not.toBe('Short check-in, no decisions');
  });
});

describe('assignment authority', () => {
  const actor = { userId: 1, role: 'OWNER', companyId: 1 };

  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
  });

  it('assigns immediately on Auto, waits on Ask, and refuses Off', async () => {
    expect(planUnassignedAction({ paused: false, mode: 'auto', cleanerId: 9, alreadyAssigned: false })).toBe('assign');
    expect(planUnassignedAction({ paused: false, mode: 'ask', cleanerId: 9, alreadyAssigned: false })).toBe('ask');
    expect(planUnassignedAction({ paused: false, mode: 'off', cleanerId: 9, alreadyAssigned: false })).toBe('alert');
    expect(planUnassignedAction({ paused: true, mode: 'auto', cleanerId: 9, alreadyAssigned: false })).toBe('paused');

    const auto = await executeTool({
      runtime: seedRuntime('auto'),
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Assign job 52',
    });
    expect(auto.status).toBe('executed');

    const askRuntime = seedRuntime('ask');
    const asked = await executeTool({
      runtime: askRuntime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Assign job 52',
    });
    expect(asked.status).toBe('awaiting_approval');
    expect((await askRuntime.domain.getTask(1, 52))?.assignedUserId).toBeNull();

    const off = await executeTool({
      runtime: seedRuntime('off'),
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Assign job 52',
    });
    expect(off.status).toBe('denied');
  });

  it('keeps Ask and Off from executing on their own', () => {
    const tool = { name: 'assign_cleaner', capability: 'scheduling.assign', risk: 'low' as const };
    expect(authorize({ agent, tool, permissions: perms('ask'), budget: healthy, featureEnabled: true }).decision).toBe('needs_approval');
    expect(authorize({ agent, tool, permissions: perms('off'), budget: healthy, featureEnabled: true }).decision).toBe('deny');
    expect(authorize({ agent, tool, permissions: perms('auto'), budget: healthy, featureEnabled: true }).decision).toBe('allow');
  });
});
