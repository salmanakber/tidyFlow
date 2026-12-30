import { toolsAvailableNow } from '@/lib/coowner/prompt';
import { executeTool } from '@/lib/coowner/execute-tool';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';
import { toolAllowedForRole } from '@/lib/coowner/roles';
import { outOfRoleReply, requestOutsideAssignedRole, teammateForRequestedRole } from '@/lib/coowner/role-scope';
import { authorize } from '@/lib/coowner/authorize';
import { evaluateBudget } from '@/lib/coowner/budget';

describe('strict role scope', () => {
  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
  });

  it('gives the model only the tools on the role allowlist', () => {
    const tools = toolsAvailableNow({
      role: 'finance',
      readOnly: false,
      permissions: [
        { capability: 'jobs.read', mode: 'auto' },
        { capability: 'scheduling.assign', mode: 'auto' },
        { capability: 'invoicing.send', mode: 'auto' },
      ],
    });
    expect(tools.some((tool) => tool.name === 'list_jobs')).toBe(true);
    expect(tools.some((tool) => tool.name === 'assign_cleaner')).toBe(false);
    expect(toolsAvailableNow({ role: '', readOnly: false, permissions: [{ capability: 'jobs.read', mode: 'auto' }] })).toEqual([]);
    expect(toolAllowedForRole('unknown', 'list_jobs')).toBe(false);
  });

  it('denies out-of-role tools again at execution even when permission is auto', async () => {
    const runtime = createMemoryRuntime({
      companies: [{ id: 1, aiCoownerEnabled: true }],
      agents: [{
        id: 7, companyId: 1, name: 'Nia', role: 'finance', status: 'active',
        monthlyBudgetCents: 500, monthlyCreditLimit: 10000, authorityPreset: 'trusted',
      }],
      permissions: [
        { agentId: 7, companyId: 1, capability: 'scheduling.assign', mode: 'auto' },
        { agentId: 7, companyId: 1, capability: 'jobs.read', mode: 'auto' },
      ],
      tasks: [{ id: 52, companyId: 1, propertyId: 3, title: 'JOB-52', status: 'PLANNED', assignedUserId: null }],
      cleaners: [{ id: 9, companyId: 1, firstName: 'Sam', lastName: 'Lee', isActive: true }],
    });
    const denied = await executeTool({
      runtime,
      actor: { userId: 1, role: 'OWNER', companyId: 1 },
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
    });
    expect(denied.status).toBe('denied');
    expect(denied.reason).toMatch(/outside Nia's role/);
    const task = await runtime.domain.getTask(1, 52);
    expect(task?.assignedUserId).toBeNull();
  });

  it('asks the teammate who handles work outside the current role', () => {
    const check = requestOutsideAssignedRole({
      agent: { id: 1, name: 'Aria', role: 'operations' },
      text: 'Any overdue invoices?',
      teammates: [
        { id: 1, name: 'Aria', role: 'operations', status: 'active' },
        { id: 2, name: 'Max', role: 'finance', status: 'active' },
      ],
    });
    expect(check.outside).toBe(true);
    expect(outOfRoleReply({
      agentName: 'Aria',
      agentRole: 'operations',
      requestedRole: check.requestedRole,
      teammates: [{ name: 'Max', role: 'finance', status: 'active' }],
    })).toBe('Ask Max. Max handles Finance & billing.');
    expect(teammateForRequestedRole(check.requestedRole, [
      { id: 1, name: 'Aria', role: 'operations', status: 'active' },
      { id: 2, name: 'Max', role: 'finance', status: 'active' },
    ])?.name).toBe('Max');
    expect(teammateForRequestedRole('operations', [
      { id: 1, name: 'Salman', role: 'insights', status: 'active' },
      { id: 2, name: 'Jani', role: 'dispatcher', status: 'active' },
    ])?.name).toBe('Jani');
    expect(requestOutsideAssignedRole({
      agent: { id: 2, name: 'Jani', role: 'dispatcher' },
      text: 'What jobs are late today?',
      teammates: [
        { id: 1, name: 'Salman', role: 'insights', status: 'active' },
        { id: 2, name: 'Jani', role: 'dispatcher', status: 'active' },
      ],
    }).outside).toBe(false);
  });

  it('still applies ask-first inside the role', () => {
    const result = authorize({
      agent: {
        id: 1, companyId: 1, name: 'Aria', role: 'operations', status: 'active',
        monthlyBudgetCents: 500, monthlyCreditLimit: 10000, authorityPreset: 'balanced',
      },
      tool: { name: 'assign_cleaner', capability: 'scheduling.assign', risk: 'low' },
      permissions: [{ capability: 'scheduling.assign', mode: 'ask' }],
      budget: evaluateBudget({ creditsUsed: 10, creditLimit: 10000, costCentsUsed: 1, budgetCents: 500 }),
      featureEnabled: true,
    });
    expect(result.decision).toBe('needs_approval');
  });
});
