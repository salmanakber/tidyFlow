import type { NextRequest } from 'next/server';
import { POST } from '@/app/api/coowner/meetings/[id]/stream/route';
import { meetingFloor } from '@/lib/coowner/meeting-floor';
import { checkCoownerRateLimit } from '@/lib/coowner/rate-limit';
import { appendMeetingMessage } from '@/lib/coowner/meetings';
import { createCoownerLlmAdapter } from '@/lib/coowner/llm-adapter';
import { executeTool } from '@/lib/coowner/execute-tool';

jest.mock('@/lib/coowner/actor', () => ({
  requireCoownerActor: async () => ({
    actor: { companyId: 15, userId: 9, role: 'OWNER' },
    settings: { maxToolIterations: 3, maxTokensPerTurn: 2048, rateLimitPerHour: 40 },
  }),
}));
jest.mock('@/lib/coowner/meetings', () => ({
  ...jest.requireActual('@/lib/coowner/meeting-phrases'),
  appendMeetingMessage: jest.fn(),
  getMeetingTurnContext: async () => ({ id: 4, messages: [{ speakerKind: 'agent', agentId: 2, content: 'Old answer.' }] }),
  pickMeetingSpeakers: (agents: Array<{ id: number; name: string }>, text: string) => {
    if (/everyone|all of you/i.test(text) && !/ruby|nia/i.test(text)) return agents;
    if (/ruby/i.test(text) || /invoice/i.test(text)) return agents.filter((agent) => agent.id === 1);
    if (/nia/i.test(text)) return agents.filter((agent) => agent.id === 2);
    return agents.slice(0, 1);
  },
}));
jest.mock('@/lib/coowner/live-minutes', () => ({ assertLiveMinutesAvailable: jest.fn() }));
jest.mock('@/lib/coowner/prisma-runtime', () => ({
  createPrismaRuntime: () => ({ getBudget: async () => ({}), getPermissions: async () => [], recordUsage: jest.fn() }),
}));
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { coownerAgent: { findMany: async () => [
    { id: 1, name: 'Ruby', role: 'finance', status: 'active' },
    { id: 2, name: 'Nia', role: 'operations', status: 'active' },
  ] } },
}));
jest.mock('@/lib/subscription', () => ({ logAIUsage: jest.fn() }));
jest.mock('@/lib/coowner/prompt', () => ({ toolsAvailableNow: () => [{ name: 'list_jobs' }] }));
jest.mock('@/lib/coowner/registry', () => ({ getTool: () => ({ risk: 'read' }) }));
jest.mock('@/lib/coowner/execute-tool', () => ({ executeTool: jest.fn() }));
jest.mock('@/lib/coowner/meeting-digest', () => ({ readMeetingDigest: () => 'Jobs today: 2/5 done' }));
jest.mock('@/lib/coowner/llm-adapter', () => ({ createCoownerLlmAdapter: jest.fn() }));

const request = (body: object) => POST(new Request('http://localhost/api/coowner/meetings/4/stream', {
  method: 'POST', body: JSON.stringify(body),
}) as NextRequest, { params: { id: '4' } });
const parse = async (response: Response) => (await response.text()).split('\n')
  .filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
const complete = jest.fn();
const result = { text: 'Two jobs. Two jobs. Nia, check?', tokensIn: 2, tokensOut: 4, toolCalls: [] };
const room = meetingFloor({ companyId: 15, userId: 9 }, 4);

beforeEach(() => {
  jest.clearAllMocks();
  complete.mockResolvedValue(result);
  (createCoownerLlmAdapter as jest.Mock).mockReturnValue({ complete });
});

test('legacy kickoff and non-owner input cannot trigger a model turn or transcript write', async () => {
  expect((await request({ kickoff: true, message: 'Joined the meeting' })).status).toBe(204);
  expect((await request({ source: 'agent', message: 'Say it again' })).status).toBe(400);
  expect((await request({ source: 'system', message: 'Report' })).status).toBe(400);
  expect(appendMeetingMessage).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});

test('SSE and voice share one floor, one reply, bounded prompt and cut-off note', async () => {
  const body = { source: 'owner', message: 'Ruby, which invoices are overdue?', inputMode: 'voice', livePlayback: true, clientMessageId: 'abc' };
  const events = await parse(await request(body));
  expect(events.filter(e => e.type === 'agent_done')).toEqual([
    expect.objectContaining({ source: 'agent', agentId: 1, text: 'Two jobs. Nia, check?' }),
  ]);
  expect(events.every(e => e.turnId === room.turnId && (e.source === 'agent' ? e.agentId === 1 : e.agentId === null))).toBe(true);
  expect(complete).toHaveBeenCalledTimes(1);
  expect(complete.mock.calls[0][0].maxTokens).toBe(180);
  expect(complete.mock.calls[0][0].messages[0].content).toContain('Jobs today: 2/5 done');
  expect(executeTool).not.toHaveBeenCalled();
  expect(room.claimSpeech(room.turnId, 1)?.text).toBe('Two jobs. Nia, check?');
  room.interrupt(room.turnId);
  expect((await request(body)).status).toBe(204);
  await parse(await request({ message: 'What about invoices?' }));
  const prompt = complete.mock.calls[1][0].messages[0].content;
  expect(prompt).toContain('Previous answer cut off');
  expect(prompt).not.toContain('Old answer.');
});

test('an explicit detail request can use a fresh targeted lookup with capped results', async () => {
  complete.mockResolvedValueOnce({ ...result, text: '', toolCalls: [{ id: 'job', name: 'list_jobs', args: {} }] });
  (executeTool as jest.Mock).mockResolvedValue({
    ok: true, status: 'executed', result: { summary: '3 completed', data: ['today', '2', '3', 'beyond top three'] },
  });
  await parse(await request({ message: 'Nia, show details for each job' }));
  expect(executeTool).toHaveBeenCalledTimes(1);
  const second = complete.mock.calls[1][0];
  expect(second.maxTokens).toBe(180);
  const tool = second.messages.find((message: any) => message.role === 'tool');
  expect(tool.content).toContain('3 completed');
  expect(tool.content).not.toContain('beyond top three');
});

test('everyone is answered one agent after another', async () => {
  complete.mockResolvedValue({ text: 'From my side.', tokensIn: 2, tokensOut: 4, toolCalls: [] });
  const events = await parse(await request({ message: 'everyone please share', inputMode: 'voice' }));
  expect(events.filter(e => e.type === 'agent_done').map(e => e.agentId)).toEqual([1, 2]);
  expect(complete).toHaveBeenCalledTimes(2);
});

test('voice heartbeats do not consume model turns', () => {
  const actor = { companyId: 22, userId: 3 };
  for (let i = 0; i < 240; i++) {
    expect(checkCoownerRateLimit({ ...actor, bucket: 'voice-maintenance', limitPerHour: 300 }).allowed).toBe(true);
  }
  expect(checkCoownerRateLimit({ ...actor, limitPerHour: 40 }).remaining).toBe(39);
});
