import {
  agreesToAgentSwitch,
  collapseRepeatedSpeech,
  declinesAgentSwitch,
  pendingSwitchFrom,
  switchOfferText,
} from '@/lib/coowner/agent-switch';
import { applyLiveTranscript, emptyLiveTranscript, visibleLiveTranscript } from '@/lib/coowner/live-transcript';
import { conversationSwitchForBoundAgent } from '@/lib/coowner/route-turn';

describe('single-agent call switch and speech', () => {
  it('offers a switch instead of claiming it already happened', () => {
    expect(switchOfferText('Aria', 'Max', 'Finance & billing')).toContain('Should I switch you over?');
    expect(switchOfferText('Aria', 'Max', 'Finance & billing')).not.toContain('Switching you over now');
  });

  it('accepts a spoken yes and rejects a stay reply', () => {
    expect(agreesToAgentSwitch('Yes, switch me over')).toBe(true);
    expect(agreesToAgentSwitch('Yes, switch me to Max')).toBe(true);
    expect(declinesAgentSwitch('No, stay with you')).toBe(true);
    expect(agreesToAgentSwitch('No, stay with you')).toBe(false);
  });

  it('reads a pending switch from the last assistant offer', () => {
    expect(
      pendingSwitchFrom([
        { role: 'user', content: 'Any overdue invoices?' },
        {
          role: 'assistant',
          content: 'Should I switch you over?',
          metadata: { pendingSwitchAgentId: 2, pendingQuestion: 'Any overdue invoices?' },
        },
        { role: 'user', content: 'Yes' },
      ])
    ).toEqual({ agentId: 2, question: 'Any overdue invoices?' });
  });

  it('collapses an immediately repeated spoken sentence', () => {
    expect(collapseRepeatedSpeech('Two invoices are overdue. Two invoices are overdue.')).toBe(
      'Two invoices are overdue.'
    );
  });

  it('does not append the same live interim transcript twice', () => {
    let state = emptyLiveTranscript();
    state = applyLiveTranscript(state, 'Any overdue', true);
    state = applyLiveTranscript(state, 'Any overdue invoices?', true);
    expect(visibleLiveTranscript(state)).toBe('Any overdue invoices?');
    state = applyLiveTranscript(state, 'Any overdue invoices?', false);
    expect(visibleLiveTranscript(state)).toBe('Any overdue invoices?');
    state = applyLiveTranscript(state, 'Any overdue invoices?', false);
    expect(visibleLiveTranscript(state)).toBe('Any overdue invoices?');
  });

  it('offers a teammate even when the owner names the current agent', () => {
    const agents = [
      { id: 1, name: 'Aria', role: 'operations', status: 'active' },
      { id: 2, name: 'Max', role: 'finance', status: 'active' },
    ];
    expect(conversationSwitchForBoundAgent(agents, 1, 'Aria, any overdue invoices?')).toEqual({
      kind: 'offer',
      agent: agents[1],
    });
    expect(conversationSwitchForBoundAgent(agents, 1, 'Any overdue invoices?')).toEqual({
      kind: 'offer',
      agent: agents[1],
    });
    expect(conversationSwitchForBoundAgent(agents, 1, 'What jobs are late today?')).toEqual({ kind: 'stay' });
  });

  it('does not invent a switch when no teammate can take the request', () => {
    const agents = [{ id: 1, name: 'Aria', role: 'operations', status: 'active' }];
    expect(conversationSwitchForBoundAgent(agents, 1, 'Any overdue invoices?')).toEqual({
      kind: 'unavailable',
      role: 'finance',
    });
  });
});
