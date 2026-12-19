import { executeTool } from '@/lib/coowner/execute-tool';
import { planAllowsAiWorkforce } from '@/lib/coowner/flags';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';
import { evaluateAlertRules, type AlertSnapshot } from '@/lib/coowner/alerts';
import {
  capabilitiesForPreset,
  creditsForPlan,
  maxAgentsForPlan,
  toolAllowedForRole,
} from '@/lib/coowner/roles';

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

describe('pre-mobile AI Workforce adjustments', () => {
  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
  });

  it('limits the workspace to Standard and Premium plans', () => {
    expect(planAllowsAiWorkforce('STANDARD')).toBe(true);
    expect(planAllowsAiWorkforce('PREMIUM')).toBe(true);
    expect(planAllowsAiWorkforce('STARTUP')).toBe(false);
    expect(maxAgentsForPlan('STANDARD')).toBe(3);
    expect(maxAgentsForPlan('PREMIUM')).toBe(5);
    expect(maxAgentsForPlan('STARTUP')).toBe(0);
    expect(creditsForPlan('STANDARD')).toBe(10000);
    expect(creditsForPlan('PREMIUM')).toBe(25000);
    expect(creditsForPlan('STARTUP')).toBe(0);
  });

  it('keeps job managers on assignment tools and insight agents read-only', () => {
    expect(toolAllowedForRole('dispatcher', 'assign_cleaner')).toBe(true);
    expect(toolAllowedForRole('dispatcher', 'draft_invoice')).toBe(false);
    expect(toolAllowedForRole('dispatcher', 'list_clients')).toBe(false);
    expect(toolAllowedForRole('insights', 'get_workspace_snapshot')).toBe(true);
    expect(toolAllowedForRole('insights', 'assign_cleaner')).toBe(false);
    expect(toolAllowedForRole('customer_care', 'list_booking_requests')).toBe(true);
    expect(toolAllowedForRole('operations', 'list_clients')).toBe(true);
    expect(capabilitiesForPreset('insights', 'trusted')['scheduling.assign']).toBe('off');
    expect(capabilitiesForPreset('dispatcher', 'balanced')['scheduling.assign']).toBe('auto');
  });

  it('lets operations read customers and live bookings in this company only', async () => {
    const runtime = createMemoryRuntime({
      companies: [
        { id: 1, aiCoownerEnabled: true, planTier: 'PREMIUM' },
        { id: 2, aiCoownerEnabled: true, planTier: 'PREMIUM' },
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
          authorityPreset: 'balanced',
        },
      ],
      permissions: [
        { agentId: 7, companyId: 1, capability: 'clients.read', mode: 'auto' },
        { agentId: 7, companyId: 1, capability: 'bookings.read', mode: 'auto' },
      ],
      clients: [
        { id: 11, companyId: 1, name: 'Ada Lovelace', isActive: true },
        { id: 22, companyId: 2, name: 'Secret Client', isActive: true },
      ],
      bookings: [
        {
          id: 31,
          companyId: 1,
          guestName: 'Ada Lovelace',
          requestedStart: '2026-12-20T09:00:00.000Z',
          status: 'pending',
          source: 'link',
        },
        {
          id: 32,
          companyId: 2,
          guestName: 'Other Guest',
          requestedStart: '2026-12-20T09:00:00.000Z',
          status: 'pending',
          source: 'link',
        },
      ],
    });

    const clients = await executeTool({
      runtime,
      actor: { userId: 1, role: 'OWNER', companyId: 1 },
      agentId: 7,
      toolName: 'list_clients',
      args: {},
    });
    expect(clients.ok).toBe(true);
    expect(JSON.stringify(clients.result)).toContain('Ada Lovelace');
    expect(JSON.stringify(clients.result)).not.toContain('Secret Client');

    const bookings = await executeTool({
      runtime,
      actor: { userId: 1, role: 'OWNER', companyId: 1 },
      agentId: 7,
      toolName: 'list_booking_requests',
      args: { status: 'pending' },
    });
    expect(bookings.ok).toBe(true);
    expect(JSON.stringify(bookings.result)).toContain('Ada Lovelace');
    expect(JSON.stringify(bookings.result)).not.toContain('Other Guest');
  });

  it('denies tools when the company plan cannot use AI Workforce', async () => {
    const runtime = createMemoryRuntime({
      companies: [{ id: 1, aiCoownerEnabled: true, planTier: 'STARTUP' }],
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
      permissions: [{ agentId: 7, companyId: 1, capability: 'jobs.read', mode: 'auto' }],
    });
    const result = await executeTool({
      runtime,
      actor: { userId: 1, role: 'OWNER', companyId: 1 },
      agentId: 7,
      toolName: 'get_todays_overview',
      args: {},
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Standard and Premium/i);
  });

  it('flags pending live bookings as attention items', () => {
    const drafts = evaluateAlertRules(
      snapshot({
        bookings: [
          {
            id: 44,
            guestName: 'Maya',
            requestedStart: new Date('2026-12-20T10:00:00.000Z'),
            status: 'pending',
          },
        ],
      })
    );
    expect(drafts.some((row) => row.kind === 'pending_booking')).toBe(true);
  });
});
