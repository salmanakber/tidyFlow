import { conversationSwitchForBoundAgent } from '@/lib/coowner/route-turn';

const agents = [
  { id: 1, name: 'Aria', role: 'operations', status: 'active' },
  { id: 2, name: 'Max', role: 'finance', status: 'active' },
];

describe('conversation switch routing', () => {
  it('switches immediately when the owner names a teammate', () => {
    expect(conversationSwitchForBoundAgent(agents, 1, 'Switch me to Max')).toEqual({
      kind: 'switch',
      agent: agents[1],
      switchOnly: true,
    });
    expect(conversationSwitchForBoundAgent(agents, 1, 'Max, what is overdue?')).toMatchObject({
      kind: 'switch',
      agent: agents[1],
      switchOnly: false,
    });
  });

  it('uses an exact agent id from the call chooser', () => {
    expect(conversationSwitchForBoundAgent(agents, 1, 'Switch me to Max', 2)).toEqual({
      kind: 'switch',
      agent: agents[1],
      switchOnly: true,
    });
  });
});
