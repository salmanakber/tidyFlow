import { consultAgent, consultLogForTests, resetConsultLogForTests } from '@/lib/coowner/consult';
import { detectFastPath } from '@/lib/coowner/fast-path';
import { avatarAssetsNeeded, avatarLookFor, avatarProviderFor, canAutoplayAvatarAudio, shouldUseStillPortrait } from '@/lib/coowner/avatar';
import { readAloudAllowed } from '@/lib/coowner/tts';
import { followUpFromAgentSpeech, routeOwnerTurn } from '@/lib/coowner/route-turn';
import { beginIdempotentTurn, finishIdempotentTurn, recordTurnEvent, resetTurnGuardForTests } from '@/lib/coowner/turn-guard';

const agents = [
  { id: 1, name: 'Luna', role: 'customer_care', status: 'active' },
  { id: 2, name: 'Max', role: 'finance', status: 'active' },
  { id: 3, name: 'Aria', role: 'operations', status: 'active' },
];

describe('AI Workforce routing', () => {
  beforeEach(() => {
    resetConsultLogForTests();
    resetTurnGuardForTests();
  });

  it('sends a join to the coordinator only', () => {
    expect(routeOwnerTurn({ agents, text: 'Joined the meeting', kickoff: true }).agentIds).toEqual([3]);
  });

  it('sends a named question to only that agent', () => {
    expect(routeOwnerTurn({ agents, text: 'Hey Luna, any complaints?' }).agentIds).toEqual([1]);
    expect(routeOwnerTurn({ agents, text: "@Max what's overdue" }).agentIds).toEqual([2]);
  });

  it('lets several named agents answer once each', () => {
    expect(routeOwnerTurn({ agents, text: 'Aria and Max, status' }).agentIds).toEqual([3, 2]);
  });

  it('turns everyone into one card per agent and no model call', () => {
    const route = routeOwnerTurn({ agents, text: 'Everyone, quick update' });
    expect(route.agentIds).toEqual([1, 2, 3]);
    expect(route.modelCalls).toBe(0);
  });

  it('still matches an agent after a rename', () => {
    const renamed = agents.map((agent) => (agent.id === 1 ? { ...agent, name: 'Lina' } : agent));
    expect(routeOwnerTurn({ agents: renamed, text: 'Hey Lina, any complaints?' }).agentIds).toEqual([1]);
  });

  it('keeps a follow-up with the last addressed agent', () => {
    expect(routeOwnerTurn({ agents, text: 'And the open ones?', lastAgentId: 2 }).agentIds).toEqual([2]);
  });

  it('lets a teammate take one named follow-up question', () => {
    expect(followUpFromAgentSpeech(agents, 3, 'Max, can you confirm the overdue invoices?')?.id).toBe(2);
    expect(followUpFromAgentSpeech(agents, 3, 'Max already covered the invoices.')).toBeNull();
    expect(followUpFromAgentSpeech(agents, 3, 'Luna and Max, can you both check?')).toBeNull();
  });

  it('lets the coordinator take an unnamed team question', () => {
    const route = routeOwnerTurn({ agents, text: 'Can someone look at this?' });
    expect(route.mode).toBe('intent');
    expect(route.agentIds).toEqual([3]);
  });

  it('never starts a turn from an agent message', () => {
    expect(routeOwnerTurn({ agents, text: 'I agree', speakerKind: 'agent' }).mode).toBe('ignored');
  });

  it('switches to the teammate whose role matches an out-of-role question', () => {
    const route = routeOwnerTurn({ agents, text: 'Any overdue invoices?', boundAgentId: 1 });
    expect(route.agentIds).toEqual([2]);
    expect(route.switchedFromAgentId).toBe(1);
    expect(route.consultRole).toBe('finance');
  });

  it('lets the named agent answer even when the topic belongs to another role', () => {
    const named = [
      { id: 8, name: 'Jani', role: 'finance', status: 'active' },
      { id: 9, name: 'Aria', role: 'operations', status: 'active' },
    ];
    expect(routeOwnerTurn({ agents: named, text: "Jani, what is going on?" }).agentIds).toEqual([8]);
    expect(routeOwnerTurn({ agents: named, text: 'what is going on' }).agentIds).toEqual([9]);
  });

  it('does not treat a welcome speaker as the person the owner just asked', () => {
    expect(routeOwnerTurn({ agents, text: "what's going on", lastAgentId: null }).agentIds).toEqual([3]);
  });

  it('still consults without posting as the other agent when no switch target exists', () => {
    const consulted = consultAgent({ from: agents[0], agents, role: 'finance', question: 'Any overdue invoices?', facts: 'Two invoices are overdue.' });
    expect(consulted?.postedByConsultedAgent).toBe(false);
    expect(consultLogForTests()).toHaveLength(1);
  });

  it('replays a duplicate client message and does not treat it as a new turn', () => {
    expect(beginIdempotentTurn(9, 'msg-1').duplicate).toBe(false);
    recordTurnEvent(9, 'msg-1', { type: 'message_done', text: 'Done' });
    finishIdempotentTurn(9, 'msg-1');
    const again = beginIdempotentTurn(9, 'msg-1');
    expect(again.duplicate).toBe(true);
    expect(again.replay?.[0]?.text).toBe('Done');
  });

  it('uses the no-model fast path for a status question', () => {
    expect(detectFastPath("what's going on")).toBe('status');
    expect(detectFastPath('please update the low supplies')).toBeNull();
  });

  it('uses a still portrait or photo when a talking portrait cannot load', () => {
    expect(shouldUseStillPortrait({ avatarType: 'stork', webgl: false })).toBe(true);
    expect(shouldUseStillPortrait({ avatarType: 'photo', webgl: true })).toBe(true);
    expect(avatarLookFor({ avatarType: 'orb', avatarUrl: null })).toBe('stork');
    expect(avatarLookFor({ avatarType: 'orb', avatarUrl: 'https://example.com/a.jpg' })).toBe('photo');
    expect(avatarAssetsNeeded('photo')).toBe(false);
    expect(avatarAssetsNeeded('stork')).toBe(true);
  });

  it('does not autoplay avatar audio without a user gesture', () => {
    expect(canAutoplayAvatarAudio(false, true)).toBe(false);
    expect(canAutoplayAvatarAudio(true, true)).toBe(true);
    expect(readAloudAllowed({ readAloud: true, userGesture: false })).toBe(false);
    expect(avatarProviderFor('stork')).toBe('stork');
    expect(avatarProviderFor('photo')).toBe('photo');
  });

  it('replays a reconnect with the same client message and does not start a second turn', () => {
    expect(beginIdempotentTurn(4, 'reconnect-1', 'conversation:8').duplicate).toBe(false);
    recordTurnEvent(4, 'reconnect-1', { type: 'message_done', text: 'Saved' }, 'conversation:8');
    finishIdempotentTurn(4, 'reconnect-1', { modelCalls: 1 }, 'conversation:8');
    const replay = beginIdempotentTurn(4, 'reconnect-1', 'conversation:8');
    expect(replay.duplicate).toBe(true);
    expect(replay.replay?.[0]?.text).toBe('Saved');
  });
});
