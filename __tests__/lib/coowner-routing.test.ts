import { consultAgent, consultLogForTests, resetConsultLogForTests } from '@/lib/coowner/consult';
import { detectFastPath } from '@/lib/coowner/fast-path';
import { avatarAssetsNeeded, avatarProviderFor, canAutoplayAvatarAudio, shouldUseOrb, validateAvatarUpload } from '@/lib/coowner/avatar';
import { readAloudAllowed } from '@/lib/coowner/tts';
import { routeOwnerTurn } from '@/lib/coowner/route-turn';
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

  it('asks one clarifying question when the team message is ambiguous', () => {
    const route = routeOwnerTurn({ agents, text: 'Can someone look at this?' });
    expect(route.mode).toBe('clarify');
    expect(route.agentIds).toEqual([]);
    expect(route.clarifyQuestion).toMatch(/Who should take this/);
  });

  it('never starts a turn from an agent message', () => {
    expect(routeOwnerTurn({ agents, text: 'I agree', speakerKind: 'agent' }).mode).toBe('ignored');
  });

  it('lets Luna consult finance without Max posting', () => {
    const route = routeOwnerTurn({ agents, text: 'Any overdue invoices?', boundAgentId: 1 });
    expect(route.agentIds).toEqual([1]);
    expect(route.consultRole).toBe('finance');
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
  });

  it('falls back to the orb and loads avatar code only when selected', () => {
    expect(shouldUseOrb({ avatarType: '3d_builtin', webgl: false })).toBe(true);
    expect(shouldUseOrb({ avatarType: 'orb', webgl: true })).toBe(true);
    expect(avatarAssetsNeeded('orb')).toBe(false);
    expect(avatarAssetsNeeded('3d_builtin')).toBe(true);
  });

  it('rejects an unsafe avatar upload', () => {
    expect(validateAvatarUpload({ filename: 'face.png', size: 10, buffer: Buffer.from('nope'), rightsAccepted: true }).ok).toBe(false);
    expect(validateAvatarUpload({ filename: 'face.glb', size: 16 * 1024 * 1024, buffer: Buffer.from('glTF'), rightsAccepted: true }).ok).toBe(false);
    expect(validateAvatarUpload({ filename: 'face.glb', size: 20, buffer: Buffer.from('glTF................'), rightsAccepted: false }).ok).toBe(false);
  });

  it('does not autoplay avatar audio without a user gesture', () => {
    expect(canAutoplayAvatarAudio(false, true)).toBe(false);
    expect(canAutoplayAvatarAudio(true, true)).toBe(true);
    expect(readAloudAllowed({ readAloud: true, userGesture: false })).toBe(false);
    expect(avatarProviderFor('realistic')).toBe('realistic-hosted');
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
