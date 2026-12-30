const pauseState = {
  emergencyPaused: false,
  autonomousEnabled: true,
  backgroundAiEnabled: false,
  meetingVoicePaused: false,
  collaborationPaused: false,
  pauseReason: null as string | null,
};

jest.mock('@/lib/coowner/pause', () => ({
  companyPauseState: async () => pauseState,
}));

import { approveAction } from '@/lib/coowner/approvals';
import { jobEligibleForAutoAssign, planUnassignedAction } from '@/lib/coowner/assignment-plan';
import { authorize } from '@/lib/coowner/authorize';
import { evaluateBudget } from '@/lib/coowner/budget';
import { executeTool } from '@/lib/coowner/execute-tool';
import { resolveGeminiLiveRuntime } from '@/lib/coowner/gemini-live';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';
import { resolveVoiceModels } from '@/lib/coowner/voice';
import { startOfCompanyLocalDay } from '@/lib/coowner/time';

const actor = { userId: 1, role: 'OWNER', companyId: 1 };
const healthy = evaluateBudget({
  creditsUsed: 10,
  creditLimit: 10000,
  costCentsUsed: 1,
  budgetCents: 500,
});

function seed(mode: 'ask' | 'auto' | 'off' = 'auto', role = 'operations') {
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
      { agentId: 7, companyId: 1, capability: 'scheduling.assign', mode },
      { agentId: 7, companyId: 1, capability: 'payroll.write', mode: 'auto' },
      { agentId: 7, companyId: 1, capability: 'records.delete', mode: 'auto' },
    ],
    tasks: [{ id: 52, companyId: 1, propertyId: 3, title: 'JOB-52', status: 'PLANNED', assignedUserId: null }],
    cleaners: [
      { id: 9, companyId: 1, firstName: 'Kahshan', lastName: 'Bai', isActive: true },
      { id: 10, companyId: 1, firstName: 'Other', lastName: 'Cleaner', isActive: true },
    ],
    properties: [{ id: 3, companyId: 1, address: '12 High St' }],
  });
}

describe('deploy gate', () => {
  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
    pauseState.emergencyPaused = false;
    pauseState.autonomousEnabled = true;
    pauseState.pauseReason = null;
  });

  it('blocks background Auto writes while Work while you are away is off', async () => {
    pauseState.autonomousEnabled = false;
    pauseState.pauseReason = 'Autonomous work is off until an owner turns it on.';
    const runtime = seed('auto');
    const result = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Background work: assign job 52',
    });
    expect(result.status).toBe('denied');
    expect((await runtime.domain.getTask(1, 52))?.assignedUserId).toBeNull();
  });

  it('still lets an owner-requested Auto assign run while away is off', async () => {
    pauseState.autonomousEnabled = false;
    const runtime = seed('auto');
    const result = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Owner asked to assign',
    });
    expect(result.status).toBe('executed');
    expect((await runtime.domain.getTask(1, 52))?.assignedUserId).toBe(9);
  });

  it('never executes Ask or Off actions without approval', async () => {
    const askRuntime = seed('ask');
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
      runtime: seed('off'),
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Assign job 52',
    });
    expect(off.status).toBe('denied');
    expect(planUnassignedAction({ paused: false, mode: 'ask', cleanerId: 9, alreadyAssigned: false })).toBe('ask');
    expect(planUnassignedAction({ paused: false, mode: 'off', cleanerId: 9, alreadyAssigned: false })).toBe('alert');
  });

  it('stops writes and approvals while the workforce is paused', async () => {
    pauseState.emergencyPaused = true;
    pauseState.autonomousEnabled = false;
    pauseState.pauseReason = 'AI Workforce is paused';
    const runtime = seed('auto');
    const denied = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Owner asked to assign',
    });
    expect(denied.status).toBe('denied');
    expect((await runtime.domain.getTask(1, 52))?.assignedUserId).toBeNull();

    pauseState.emergencyPaused = false;
    pauseState.autonomousEnabled = true;
    const finance = seed('auto', 'finance');
    const pending = await executeTool({
      runtime: finance,
      actor,
      agentId: 7,
      toolName: 'change_payroll',
      args: { payrollId: 4 },
      reason: 'Payroll check',
    });
    expect(pending.status).toBe('awaiting_approval');
    pauseState.emergencyPaused = true;
    pauseState.autonomousEnabled = false;
    const blocked = await approveAction({
      runtime: finance,
      actor,
      approvalId: pending.approvalId!,
    });
    expect(blocked.status).toBe('paused');
  });

  it('denies a paused agent', () => {
    const result = authorize({
      agent: {
        id: 7,
        companyId: 1,
        name: 'Aria',
        role: 'operations',
        status: 'paused',
        monthlyBudgetCents: 500,
        monthlyCreditLimit: 10000,
        authorityPreset: 'balanced',
      },
      tool: { name: 'assign_cleaner', capability: 'scheduling.assign', risk: 'low' },
      permissions: [{ capability: 'scheduling.assign', mode: 'auto' }],
      budget: healthy,
      featureEnabled: true,
    });
    expect(result.decision).toBe('deny');
  });

  it('does not assign the same job twice', async () => {
    const runtime = seed('auto');
    const first = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 9 },
      reason: 'Owner asked to assign',
    });
    expect(first.status).toBe('executed');
    const second = await executeTool({
      runtime,
      actor,
      agentId: 7,
      toolName: 'assign_cleaner',
      args: { taskId: 52, cleanerId: 10 },
      reason: 'Owner asked to reassign',
    });
    expect(second.status).toBe('failed');
    expect(second.reason).toMatch(/already assigned/i);
    expect((await runtime.domain.getTask(1, 52))?.assignedUserId).toBe(9);
  });

  it('does not auto-assign past-dated or undated jobs', () => {
    const now = new Date('2026-12-22T12:00:00.000Z');
    expect(jobEligibleForAutoAssign(new Date('2026-12-22T08:00:00.000Z'), 'UTC', now)).toBe(true);
    expect(jobEligibleForAutoAssign(new Date('2026-12-23T08:00:00.000Z'), 'UTC', now)).toBe(true);
    expect(jobEligibleForAutoAssign(new Date('2026-12-21T08:00:00.000Z'), 'UTC', now)).toBe(false);
    expect(jobEligibleForAutoAssign(new Date('2024-01-15T09:00:00.000Z'), 'UTC', now)).toBe(false);
    expect(jobEligibleForAutoAssign(null, 'UTC', now)).toBe(false);
    expect(startOfCompanyLocalDay('UTC', now).toISOString()).toBe('2026-12-22T00:00:00.000Z');
  });

  it('always asks before payroll changes and deletions, even on Auto', async () => {
    const finance = seed('auto', 'finance');
    const custom = seed('auto', 'custom');
    const payroll = await executeTool({
      runtime: finance,
      actor,
      agentId: 7,
      toolName: 'change_payroll',
      args: { payrollId: 4, note: 'pay now' },
      reason: 'Payroll check',
    });
    const deletion = await executeTool({
      runtime: custom,
      actor,
      agentId: 7,
      toolName: 'delete_record',
      args: { recordType: 'task', recordId: 52 },
      reason: 'Delete check',
    });
    expect(payroll.status).toBe('awaiting_approval');
    expect(deletion.status).toBe('awaiting_approval');
    expect((await custom.domain.getTask(1, 52))?.assignedUserId).toBeNull();
  });

  it('prefers admin voice and live model names over environment defaults', () => {
    const voice = resolveVoiceModels({
      groqSttModel: 'admin-stt',
      groqTtsModel: 'admin-tts',
      geminiTtsModel: 'admin-gemini-tts',
      env: { GROQ_STT_MODEL: 'env-stt', GROQ_TTS_MODEL: 'env-tts', GEMINI_TTS_MODEL: 'env-gemini-tts' },
    });
    expect(voice.groqSttModel).toBe('admin-stt');
    expect(voice.groqTtsModel).toBe('admin-tts');
    expect(voice.geminiTtsModels[0]).toBe('admin-gemini-tts');
    expect(voice.groqSttSource).toBe('admin');
    expect(voice.groqTtsSource).toBe('admin');
    expect(voice.geminiTtsSource).toBe('admin');

    const live = resolveGeminiLiveRuntime({
      enabled: true,
      adminModel: 'admin-live-model',
      envModel: 'env-live-model',
      keyConfigured: true,
      keySource: 'database',
    });
    expect(live.model).toBe('admin-live-model');
    expect(live.modelSource).toBe('admin');
    expect(live.keySource).toBe('database');
  });
});
