import { approveAction, declineAction } from '@/lib/coowner/approvals';
import { executeTool } from '@/lib/coowner/execute-tool';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';

function seedRuntime(mode: 'ask' | 'auto' = 'ask', role = 'operations') {
  return createMemoryRuntime({
    companies: [{ id: 1, aiCoownerEnabled: true }],
    agents: [
      {
        id: 7,
        companyId: 1,
        name: 'Aria',
        role,
        status: 'active',
        monthlyBudgetCents: 500,
        monthlyCreditLimit: 10000,
        authorityPreset: 'balanced',
      },
    ],
    permissions: [
      { agentId: 7, companyId: 1, capability: 'jobs.read', mode: 'auto' },
      { agentId: 7, companyId: 1, capability: 'scheduling.assign', mode },
      { agentId: 7, companyId: 1, capability: 'invoicing.send', mode: 'auto' },
    ],
    tasks: [
      {
        id: 52,
        companyId: 1,
        propertyId: 3,
        title: 'JOB-52',
        status: 'PLANNED',
        assignedUserId: null,
      },
    ],
    cleaners: [{ id: 9, companyId: 1, firstName: 'Kahshan', lastName: 'Bai', isActive: true }],
    properties: [{ id: 3, companyId: 1, address: '12 High St' }],
  });
}

describe('approval flow', () => {
  const actor = { userId: 1, role: 'OWNER', companyId: 1 };

  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
  });

  it('lists pending jobs without sending an invalid task status', async () => {
    const runtime = seedRuntime('auto');
    const result = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'list_jobs',
      args: { status: 'pending' },
    });
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result.result)).toContain('JOB-52');
  });

  it('parks ask-mode writes for approval, then executes after approve', async () => {
    const runtime = seedRuntime('ask');
    const pending = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Closest cleaner',
    });
    expect(pending.status).toBe('awaiting_approval');
    expect(runtime.approvals).toHaveLength(1);
    const taskBefore = await runtime.domain.getTask(1, 52);
    expect(taskBefore?.assignedUserId).toBeNull();

    const approved = await approveAction({
      runtime,
      actor,
      approvalId: pending.approvalId!,
    });
    expect(approved.status).toBe('executed');
    const taskAfter = await runtime.domain.getTask(1, 52);
    expect(taskAfter?.assignedUserId).toBe(9);
  });

  it('does not execute a declined action', async () => {
    const runtime = seedRuntime('ask');
    const pending = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
    });
    const declined = await declineAction({
      runtime,
      actor,
      approvalId: pending.approvalId!,
    });
    expect(declined.status).toBe('declined');
    const task = await runtime.domain.getTask(1, 52);
    expect(task?.assignedUserId).toBeNull();
  });

  it('returns the same approval when a waiting change is asked again', async () => {
    const runtime = seedRuntime('ask');
    const pending = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
    });
    const again = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
    });
    expect(again.status).toBe('awaiting_approval');
    expect(again.approvalId).toBe(pending.approvalId);
    expect(runtime.approvals).toHaveLength(1);
  });

  it('updates a supply when the owner assigned supply control', async () => {
    const runtime = createMemoryRuntime({
      companies: [{ id: 1, aiCoownerEnabled: true }],
      agents: [
        {
          id: 7,
          companyId: 1,
          name: 'Aria',
          role: 'operations',
          status: 'active',
          monthlyBudgetCents: 500,
          monthlyCreditLimit: 10000,
          authorityPreset: 'balanced',
        },
      ],
      permissions: [{ agentId: 7, companyId: 1, capability: 'supplies.write', mode: 'auto' }],
      supplies: [{ id: 3, companyId: 1, name: 'Bleach', unit: 'bottles', currentStock: 1, minStock: 4, isActive: true }],
    });
    const result = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'update_supply',
      args: { supplyId: 3, currentStock: 12 },
    });
    expect(result.status).toBe('executed');
    const supplies = await runtime.domain.listSupplies(1);
    expect(supplies[0]?.currentStock).toBe(12);
  });

  it('denies a property update that sits outside the dispatcher role', async () => {
    const runtime = createMemoryRuntime({
      companies: [{ id: 1, aiCoownerEnabled: true }],
      agents: [
        {
          id: 7,
          companyId: 1,
          name: 'Aria',
          role: 'dispatcher',
          status: 'active',
          monthlyBudgetCents: 500,
          monthlyCreditLimit: 10000,
          authorityPreset: 'custom',
        },
      ],
      permissions: [{ agentId: 7, companyId: 1, capability: 'properties.write', mode: 'auto' }],
      properties: [{ id: 3, companyId: 1, address: '12 High St', notes: 'Side gate' }],
    });
    const result = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'update_property',
      args: { propertyId: 3, notes: 'Use the front door' },
    });
    expect(result.status).toBe('denied');
    expect(result.reason).toMatch(/outside .* role/i);
    const property = await runtime.domain.getProperty(1, 3);
    expect(property?.notes).toBe('Side gate');
  });

  it('keeps high-risk invoice sends propose-only even after approval', async () => {
    const runtime = seedRuntime('auto', 'finance');
    const pending = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'send_invoice',
      args: { taskId: 52 },
    });
    expect(pending.status).toBe('awaiting_approval');
    const approved = await approveAction({
      runtime,
      actor,
      approvalId: pending.approvalId!,
    });
    expect(approved.status).toBe('approved');
    expect((approved.result as any)?.data?.executed).toBe(false);
  });
});
