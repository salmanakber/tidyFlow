import {
  meetingInviteDue,
  pickMeetingSpeakers,
  wantsEmailedReport,
} from '@/lib/coowner/meetings';

const agents = [
  { id: 1, name: 'Aria', role: 'operations', status: 'active' },
  { id: 2, name: 'Nia', role: 'finance', status: 'active' },
  { id: 3, name: 'Mo', role: 'dispatcher', status: 'active' },
  { id: 4, name: 'Paused', role: 'hr', status: 'paused' },
  { id: 5, name: 'Bea', role: 'customer_care', status: 'active' },
];

describe('AI Workforce meetings', () => {
  it('welcomes with every active agent, then keeps later answers to the asked person', () => {
    expect(pickMeetingSpeakers(agents, 'Joined the meeting', true).map((row) => row.name)).toEqual([
      'Mo',
      'Aria',
      'Bea',
      'Nia',
    ]);
    expect(pickMeetingSpeakers(agents, 'everyone, please share').map((row) => row.id)).toEqual([3, 1, 5, 2]);
    expect(pickMeetingSpeakers(agents, "What's the report today?").map((row) => row.name)).toEqual(['Aria']);
  });

  it('routes a named or topical question to the right agent', () => {
    expect(pickMeetingSpeakers(agents, 'Nia, which invoices are overdue?').map((row) => row.name)).toEqual(['Nia']);
    expect(pickMeetingSpeakers(agents, 'Any pending live bookings?').map((row) => row.name)).toEqual(['Bea']);
  });

  it('sends a daily invite once the meeting time has arrived', () => {
    expect(
      meetingInviteDue({
        enabled: true,
        meetingTime: '09:00',
        lastInviteDate: null,
        dateKey: '2026-12-19',
        hhmm: '09:00',
      })
    ).toBe(true);
    expect(
      meetingInviteDue({
        enabled: true,
        meetingTime: '09:00',
        lastInviteDate: '2026-12-19',
        dateKey: '2026-12-19',
        hhmm: '09:05',
      })
    ).toBe(false);
    expect(
      meetingInviteDue({
        enabled: false,
        meetingTime: '09:00',
        dateKey: '2026-12-19',
        hhmm: '10:00',
      })
    ).toBe(false);
  });

  it('treats yes as email consent after the standup offer', () => {
    expect(wantsEmailedReport('Please email the report', false)).toBe(true);
    expect(wantsEmailedReport('yes', true)).toBe(true);
    expect(wantsEmailedReport('yes', false)).toBe(false);
  });
});
