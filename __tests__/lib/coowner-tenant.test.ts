import { executeTool } from '@/lib/coowner/execute-tool';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';
import {
  resolveCoownerWorkspaceCompany,
  stripTenantArgs,
} from '@/lib/coowner/scope';

function twoCompanyRuntime() {
  return createMemoryRuntime({
    companies: [
      { id: 1, aiCoownerEnabled: true },
      { id: 2, aiCoownerEnabled: true },
    ],
    agents: [
      {
        id: 7,
        companyId: 1,
        name: 'Aria',
        role: 'operations',
        status: 'active',
        monthlyBudgetCents: 500,
        monthlyCreditLimit: 10000,
        authorityPreset: 'trusted',
      },
      {
        id: 8,
        companyId: 2,
        name: 'Max',
        role: 'operations',
        status: 'active',
        monthlyBudgetCents: 500,
        monthlyCreditLimit: 10000,
        authorityPreset: 'trusted',
      },
    ],
    permissions: [
      { agentId: 7, companyId: 1, capability: 'jobs.read', mode: 'auto' },
      { agentId: 7, companyId: 1, capability: 'scheduling.assign', mode: 'auto' },
      { agentId: 8, companyId: 2, capability: 'jobs.read', mode: 'auto' },
    ],
    tasks: [
      { id: 52, companyId: 1, propertyId: 3, title: 'A job', status: 'PLANNED', assignedUserId: null },
      { id: 99, companyId: 2, propertyId: 4, title: 'B job', status: 'PLANNED', assignedUserId: null },
    ],
    cleaners: [
      { id: 9, companyId: 1, firstName: 'Kahshan', isActive: true },
      { id: 19, companyId: 2, firstName: 'Other', isActive: true },
    ],
    properties: [
      { id: 3, companyId: 1, address: 'A street' },
      { id: 4, companyId: 2, address: 'B street' },
    ],
    notes: [
      { id: 1, taskId: 99, content: 'Company B secret', noteType: 'note', status: 'OPEN' },
    ],
  });
}

describe('cross-tenant isolation', () => {
  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
  });

  it('binds company id to the user DB company, not a requested foreign workspace', () => {
    expect(() =>
      resolveCoownerWorkspaceCompany({
        user: { id: 1, role: 'OWNER', companyId: 1, isActive: true },
        workspaceCompanyId: 2,
      })
    ).toThrow(/does not match/i);
  });

  it('rejects manager access in v1', () => {
    expect(() =>
      resolveCoownerWorkspaceCompany({
        user: { id: 2, role: 'MANAGER', companyId: 1, isActive: true },
        workspaceCompanyId: 1,
      })
    ).toThrow(/owners and company admins/i);
  });

  it('strips model-supplied company ids', () => {
    expect(stripTenantArgs({ taskId: 52, companyId: 2, company_id: 2 })).toEqual({ taskId: 52 });
  });

  it('never lets company A read or assign company B jobs', async () => {
    const runtime = twoCompanyRuntime();
    const actor = { userId: 1, role: 'OWNER', companyId: 1 };

    const details = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'get_job_details',
      args: { taskId: 99, companyId: 2 },
    });
    expect(details.status).toBe('failed');

    const assign = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 99, cleanerId: 19, companyId: 2 },
    });
    expect(assign.status).toBe('failed');
    const foreign = await runtime.domain.getTask(2, 99);
    expect(foreign?.assignedUserId).toBeNull();
  });

  it('cannot load another company agent by id', async () => {
    const runtime = twoCompanyRuntime();
    await expect(
      executeTool({
        runtime,
        actor: { userId: 1, role: 'OWNER', companyId: 1 },
        agentId: 8,
        toolName: 'get_todays_overview',
        args: {},
      })
    ).rejects.toThrow(/Agent not found/);
  });
});
