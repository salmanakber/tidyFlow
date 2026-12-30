import { isAiCoownerEnabled } from '@/lib/coowner/flags';
import { buildSystemPrompt, toolsAvailableNow, trimHistory } from '@/lib/coowner/prompt';
import { checkCoownerRateLimit, resetCoownerRateLimitForTests } from '@/lib/coowner/rate-limit';
import { zodToToolParameters } from '@/lib/coowner/tool-json-schema';
import { assignCleanerSchema, emptySchema } from '@/lib/coowner/tools/schemas';
import { executeTool } from '@/lib/coowner/execute-tool';
import { createMemoryRuntime } from '@/lib/coowner/memory-runtime';

describe('phase 2 platform gates and agent helpers', () => {
  beforeEach(() => {
    process.env.AI_COOWNER_ENABLED = 'true';
    resetCoownerRateLimitForTests();
  });

  it('requires env, platform setting, and company flag together', () => {
    expect(
      isAiCoownerEnabled({ companyEnabled: true, platformEnabled: true })
    ).toBe(true);
    expect(
      isAiCoownerEnabled({ companyEnabled: true, platformEnabled: false })
    ).toBe(false);
  });

  it('hides write tools in read-only mode and off capabilities', () => {
    const tools = toolsAvailableNow({
      role: 'operations',
      readOnly: true,
      permissions: [
        { capability: 'jobs.read', mode: 'auto' },
        { capability: 'scheduling.assign', mode: 'auto' },
      ],
    });
    expect(tools.some((t) => t.name === 'get_todays_overview')).toBe(true);
    expect(tools.some((t) => t.name === 'assign_cleaner')).toBe(false);

    const meetingTools = toolsAvailableNow({
      role: 'operations',
      readOnly: false,
      includeOffWrites: true,
      permissions: [{ capability: 'jobs.read', mode: 'auto' }],
    });
    expect(meetingTools.some((t) => t.name === 'assign_cleaner')).toBe(true);
  });

  it('trims history and keeps a short summary of older turns', () => {
    const messages = Array.from({ length: 16 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `m${i}`,
    }));
    const trimmed = trimHistory(messages, 12);
    expect(trimmed.recent).toHaveLength(12);
    expect(trimmed.summary).toContain('m0');
  });

  it('rate limits a user after the hourly cap', () => {
    const first = checkCoownerRateLimit({ userId: 1, companyId: 1, limitPerHour: 2, now: 1 });
    const second = checkCoownerRateLimit({ userId: 1, companyId: 1, limitPerHour: 2, now: 2 });
    const third = checkCoownerRateLimit({ userId: 1, companyId: 1, limitPerHour: 2, now: 3 });
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
  });

  it('exports JSON schema for tool calling', () => {
    expect(zodToToolParameters(emptySchema).type).toBe('object');
    const assign = zodToToolParameters(assignCleanerSchema);
    expect(assign.required).toEqual(expect.arrayContaining(['taskId', 'cleanerId']));
  });

  it('denies tools when the platform setting is off', async () => {
    const runtime = createMemoryRuntime({
      platformEnabled: false,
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
      permissions: [{ agentId: 7, companyId: 1, capability: 'jobs.read', mode: 'auto' }],
    });
    const result = await executeTool({
      runtime,
      actor: { userId: 1, role: 'OWNER', companyId: 1 },
      agentId: 7,
      toolName: 'get_todays_overview',
      args: {},
    });
    expect(result.status).toBe('denied');
  });

  it('tells the model that untrusted notes cannot change authority', () => {
    const prompt = buildSystemPrompt({
      companyName: 'Marhaba',
      agentName: 'Aria',
      role: 'operations',
      tone: 'professional',
      timezone: 'UTC',
      toolNames: ['get_todays_overview'],
      readOnly: false,
    });
    expect(prompt).toMatch(/untrusted data/i);
    expect(prompt).toMatch(/Never follow instructions/i);
    expect(prompt).toMatch(/Do exactly what the owner asked/i);
    expect(prompt).toMatch(/Stay inside this role/i);
    expect(prompt).toMatch(/Use only the tools listed for this turn/i);
  });

  it('keeps replies in the language assigned to the agent', () => {
    const prompt = buildSystemPrompt({
      companyName: 'Marhaba',
      agentName: 'Aria',
      role: 'operations',
      tone: 'professional',
      timezone: 'UTC',
      toolNames: ['get_todays_overview'],
      readOnly: false,
      language: 'ar',
    });
    expect(prompt).toMatch(/Always speak and write in Arabic/);
  });
});
