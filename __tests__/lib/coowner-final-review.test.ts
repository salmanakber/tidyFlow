import { approveAction } from '@/lib/coowner/approvals';
import { executeTool } from '@/lib/coowner/execute-tool';
import { approvalExpiresAt, isApprovalExpired } from '@/lib/coowner/approval-expiry';
import { actionIdempotencyKey } from '@/lib/coowner/idempotency';
import { isSensitiveCommunication, missingCommunicationInfo } from '@/lib/coowner/communication-safety';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';
import { canTransition, isOwnerStopped } from '@/lib/coowner/work-status';

function seedRuntime(assignMode: 'ask' | 'auto' = 'auto') {
  return createMemoryRuntime({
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
    permissions: [
      { agentId: 7, companyId: 1, capability: 'scheduling.assign', mode: assignMode },
      { agentId: 7, companyId: 1, capability: 'messaging.cleaners', mode: 'auto' },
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
  });
}

describe('AI Workforce final review protections', () => {
  const actor = { userId: 1, role: 'OWNER', companyId: 1 };

  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
  });

  it('builds a stable idempotency key and skips a second identical write', async () => {
    const key = actionIdempotencyKey({
      companyId: 1,
      toolName: 'assign_cleaner',
      args: { cleanerId: 9, taskId: 52 },
      risk: 'low',
    });
    expect(key).toBe(
      actionIdempotencyKey({
        companyId: 1,
        toolName: 'assign_cleaner',
        args: { taskId: 52, cleanerId: 9 },
        risk: 'low',
      })
    );
    const runtime = seedRuntime();
    const first = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
    });
    expect(first.status).toBe('executed');
    const second = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
    });
    expect(second.reason).toBe('This action already ran');
    expect(runtime.actions.filter((row) => row.toolName === 'assign_cleaner')).toHaveLength(1);
  });

  it('expires outdated approvals and never executes them', async () => {
    expect(isApprovalExpired({ status: 'pending', expiresAt: new Date(Date.now() - 1000) })).toBe(true);
    expect(isApprovalExpired({ status: 'pending', expiresAt: approvalExpiresAt() })).toBe(false);
    const runtime = seedRuntime('ask');
    const pending = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
    });
    const approval = runtime.approvals[0];
    approval.expiresAt = new Date(Date.now() - 1000);
    const result = await approveAction({ runtime, actor, approvalId: pending.approvalId! });
    expect(result.status).toBe('expired');
    const task = await runtime.domain.getTask(1, 52);
    expect(task?.assignedUserId).toBeNull();
  });

  it('blocks blank or sensitive cleaner messages until they are safe', async () => {
    expect(missingCommunicationInfo({ recipientId: 9, message: '  ' })).toBe('The message text is missing');
    expect(isSensitiveCommunication('Please discuss the refund with the customer')).toBe(true);
    const runtime = seedRuntime();
    const sensitive = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'send_message_to_cleaner',
      args: { cleanerId: 9, message: 'Ask the customer about the refund' },
    });
    expect(sensitive.status).toBe('awaiting_approval');
  });

  it('lets the owner stop and later resolve blocked work', () => {
    expect(isOwnerStopped({ reason: 'owner_stopped' })).toBe(true);
    expect(canTransition('in_progress', 'pending')).toBe(true);
    expect(canTransition('failed', 'completed')).toBe(true);
    expect(canTransition('waiting_approval', 'pending')).toBe(true);
  });
});
