import { authorize } from '@/lib/coowner/authorize';
import { evaluateBudget } from '@/lib/coowner/budget';
import type { CoownerAgentRecord, CoownerPermissionRecord } from '@/lib/coowner/types';

const agent: CoownerAgentRecord = {
  id: 1,
  companyId: 10,
  name: 'Aria',
  role: 'operations',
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

function perms(mode: string, capability = 'scheduling.assign'): CoownerPermissionRecord[] {
  return [{ capability, mode }];
}

describe('authorize matrix', () => {
  const tool = { name: 'assign_cleaner', capability: 'scheduling.assign', risk: 'low' as const };

  it('denies when the feature flag is off', () => {
    const result = authorize({
      agent,
      tool,
      permissions: perms('auto'),
      budget: healthy,
      featureEnabled: false,
    });
    expect(result.decision).toBe('deny');
  });

  it('denies everything when the agent is paused', () => {
    const result = authorize({
      agent: { ...agent, status: 'paused' },
      tool,
      permissions: perms('auto'),
      budget: healthy,
      featureEnabled: true,
    });
    expect(result.decision).toBe('deny');
  });

  it('denies when capability mode is off', () => {
    const result = authorize({
      agent,
      tool,
      permissions: perms('off'),
      budget: healthy,
      featureEnabled: true,
    });
    expect(result.decision).toBe('deny');
  });

  it('asks when capability mode is ask', () => {
    const result = authorize({
      agent,
      tool,
      permissions: perms('ask'),
      budget: healthy,
      featureEnabled: true,
    });
    expect(result.decision).toBe('needs_approval');
  });

  it('allows auto when within limits', () => {
    const result = authorize({
      agent,
      tool,
      permissions: perms('auto'),
      budget: healthy,
      featureEnabled: true,
    });
    expect(result.decision).toBe('allow');
  });

  it('never auto-allows high-risk tools', () => {
    const result = authorize({
      agent: { ...agent, role: 'finance' },
      tool: { name: 'send_invoice', capability: 'invoicing.send', risk: 'high' },
      permissions: [{ capability: 'invoicing.send', mode: 'auto' }],
      budget: healthy,
      featureEnabled: true,
    });
    expect(result.decision).toBe('needs_approval');
  });

  it('asks when auto would exceed a numeric limit', () => {
    const result = authorize({
      agent: { ...agent, role: 'finance' },
      tool: { name: 'draft_invoice', capability: 'invoicing.draft', risk: 'medium' },
      args: { amount: 250 },
      permissions: [{ capability: 'invoicing.draft', mode: 'auto', limits: { maxInvoiceAmount: 100 } }],
      budget: healthy,
      featureEnabled: true,
    });
    expect(result.decision).toBe('needs_approval');
  });
});
