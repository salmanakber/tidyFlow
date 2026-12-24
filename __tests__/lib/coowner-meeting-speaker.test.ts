import { resolveMeetingSpeaker } from '@/lib/coowner/route-turn';

const operations = { id: 1, name: 'Aria', role: 'operations', status: 'active' };
const finance = { id: 2, name: 'Nia', role: 'finance', status: 'active' };
const dispatcher = { id: 3, name: 'Jani', role: 'dispatcher', status: 'active' };
const care = { id: 4, name: 'Bea', role: 'customer_care', status: 'active' };
const hr = { id: 5, name: 'Mo', role: 'hr', status: 'active' };
const coordinator = { id: 6, name: 'Salman', role: 'insights', status: 'active' };
const paused = { id: 7, name: 'Luna', role: 'customer_care', status: 'paused' };
const agents = [operations, finance, dispatcher, care, hr, coordinator, paused];

describe('resolveMeetingSpeaker', () => {
  it.each([
    ['Hey @bEa, any invoices overdue?', care],
    ['Jani and Aria, any complaints?', dispatcher],
    ['Customer care, then Nia, who is on shift?', care],
    ['Job manager and finance, give an update', dispatcher],
    ['Mo, ask operations about the jobs', hr],
    ['Ops, any overdue invoices?', operations],
    ['HR, how much revenue came in?', hr],
    ['Company insight, check bookings', coordinator],
  ] as const)('honors the first exact address in "%s" over the topic and floor', (text, expected) => {
    expect(resolveMeetingSpeaker(agents, text, finance.id)).toBe(expected);
  });

  it('matches a renamed agent literally, including punctuation and multiple words', () => {
    const renamed = { ...care, name: 'Bea (UK)' };
    expect(resolveMeetingSpeaker([finance, renamed], 'Bea (UK), check invoices', null)).toBe(renamed);
  });

  it.each([
    'Is this the right area?',
    'Johnny, go on',
    'More about California?',
    'And the open ones?',
    'And today?',
    'Their status?',
    'What happened next?',
  ])('keeps the floor for "%s" without fuzzy or substring matches', (text) => {
    expect(resolveMeetingSpeaker(agents, text, care.id)).toBe(care);
  });

  it.each([
    ['What is our revenue today?', finance],
    ['Any pending live bookings?', care],
    ['Which jobs are unassigned?', dispatcher],
    ['Who is on shift today?', hr],
    ['What jobs are late?', operations],
    ['What happened today?', operations],
    ['How is the business doing?', coordinator],
  ] as const)('routes a new topic with or without a floor: "%s"', (text, expected) => {
    expect(resolveMeetingSpeaker(agents, text, null)).toBe(expected);
    expect(resolveMeetingSpeaker(agents, text, expected === finance ? care.id : finance.id)).toBe(expected);
  });

  it('keeps the current speaker when another agent shares the topic', () => {
    const second = { ...finance, id: 8, name: 'Max' };
    expect(resolveMeetingSpeaker([...agents, second], 'And the other invoices?', second.id)).toBe(second);
  });

  it('ignores inactive addresses and stale floors and falls back to one active coordinator', () => {
    expect(resolveMeetingSpeaker(agents, 'Luna, go ahead', paused.id)).toBe(coordinator);
    expect(resolveMeetingSpeaker(agents, 'Everyone, quick update', 99)).toBe(coordinator);
    expect(resolveMeetingSpeaker([finance, operations], 'Any updates?', null)).toBe(operations);
    expect(resolveMeetingSpeaker([paused], 'Luna?', paused.id)).toBeNull();
    expect(resolveMeetingSpeaker([], 'Anyone?', null)).toBeNull();
  });
});
