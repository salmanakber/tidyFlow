import { creditsFromTokens, evaluateBudget, forecastMonthCredits } from '@/lib/coowner/budget';
import { executeTool } from '@/lib/coowner/execute-tool';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';

describe('budget guard', () => {
  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
  });

  it('weights output tokens more heavily than input tokens', () => {
    expect(creditsFromTokens(100, 50)).toBe(2);
    expect(creditsFromTokens(22185, 2427)).toBe(271);
  });

  it('forecasts from the days that actually used credits', () => {
    expect(forecastMonthCredits(271, 1, 31)).toBe(8401);
  });

  it('warns at 80% and exceeds at 100%', () => {
    const warn = evaluateBudget({
      creditsUsed: 8000,
      creditLimit: 10000,
      costCentsUsed: 10,
      budgetCents: 500,
    });
    expect(warn.warning).toBe(true);
    expect(warn.exceeded).toBe(false);

    const cap = evaluateBudget({
      creditsUsed: 10000,
      creditLimit: 10000,
      costCentsUsed: 10,
      budgetCents: 500,
    });
    expect(cap.exceeded).toBe(true);
  });

  it('degrades to read-only when the agent credit cap is hit', async () => {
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
          monthlyCreditLimit: 100,
          authorityPreset: 'trusted',
        },
      ],
      permissions: [
        { agentId: 7, companyId: 1, capability: 'jobs.read', mode: 'auto' },
        { agentId: 7, companyId: 1, capability: 'scheduling.assign', mode: 'auto' },
      ],
      creditsUsedByAgent: { 7: 100 },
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
      cleaners: [{ id: 9, companyId: 1, firstName: 'Kahshan', isActive: true }],
    });

    const actor = { userId: 1, role: 'OWNER', companyId: 1 };
    const read = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'get_todays_overview',
      args: {},
    });
    expect(read.status).toBe('executed');

    const write = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
    });
    expect(write.status).toBe('denied');
    expect(write.reason).toMatch(/read-only/i);
  });
});
