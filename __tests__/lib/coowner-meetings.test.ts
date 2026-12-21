import {
  asksToEmailReport,
  buildMeetingReportHtml,
  confirmsEmailedReport,
  meetingInviteDue,
  pickMeetingSpeakers,
  wantsEmailedReport,
  wantsEndMeeting,
} from '@/lib/coowner/meetings';
import { friendlyTurnLimits } from '@/lib/coowner/credit-guard';
import { DEFAULT_COOWNER_PLATFORM_SETTINGS } from '@/lib/coowner/platform-settings';
import { resolveGeminiLiveRuntime } from '@/lib/coowner/gemini-live';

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
    expect(pickMeetingSpeakers(agents, "what's going on", false, 2).map((row) => row.name)).toEqual(['Aria']);
    expect(pickMeetingSpeakers(agents, 'Nia, what is going on?').map((row) => row.name)).toEqual(['Nia']);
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

  it('does not email a report until the owner confirms', () => {
    expect(asksToEmailReport("What's the report today?")).toBe(false);
    expect(confirmsEmailedReport("What's the report today?", true)).toBe(false);
    expect(asksToEmailReport('Please email the report')).toBe(true);
    expect(confirmsEmailedReport('Please email the report', false)).toBe(false);
    expect(wantsEmailedReport('Please email the report', false)).toBe(false);
    expect(confirmsEmailedReport('yes', true)).toBe(true);
    expect(confirmsEmailedReport('yes', false)).toBe(false);
  });

  it('builds a branded standup email and escapes meeting text', () => {
    const html = buildMeetingReportHtml({
      companyName: 'North <Clean>',
      dateKey: '2026-12-19',
      hostName: 'Maya',
      messages: [{ speakerKind: 'agent', content: 'Two jobs are late.', agent: { name: 'Aria', role: 'operations' } }],
    });
    expect(html).toContain('Standup report');
    expect(html).toContain('North &lt;Clean&gt;');
    expect(html).toContain('Two jobs are late.');
    expect(html).not.toContain('North <Clean>');
  });

  it('tightens AI turns when credits are low', () => {
    const normal = friendlyTurnLimits({
      settings: DEFAULT_COOWNER_PLATFORM_SETTINGS,
      budget: { warning: false, exceeded: false, percent: 20 },
    });
    const low = friendlyTurnLimits({
      settings: DEFAULT_COOWNER_PLATFORM_SETTINGS,
      budget: { warning: true, exceeded: false, percent: 85 },
    });
    expect(normal.maxIterations).toBeLessThanOrEqual(4);
    expect(low.maxIterations).toBeLessThanOrEqual(2);
    expect(low.maxTokens).toBeLessThan(normal.maxTokens);
    expect(low.forceLite).toBe(true);
  });

  it('uses the admin Live model first, then the environment, then the default', () => {
    expect(
      resolveGeminiLiveRuntime({
        enabled: true,
        adminModel: 'gemini-4-live',
        envModel: 'gemini-live-1',
        keyConfigured: true,
        keySource: 'database',
      })
    ).toMatchObject({ model: 'gemini-4-live', modelSource: 'admin', keySource: 'database' });
    expect(
      resolveGeminiLiveRuntime({
        enabled: true,
        adminModel: '',
        envModel: 'gemini-2.5-flash-native-audio-preview-12-2025',
        keyConfigured: true,
        keySource: 'environment',
      })
    ).toMatchObject({ model: 'gemini-2.5-flash-native-audio-preview-12-2025', modelSource: 'environment' });
    expect(
      resolveGeminiLiveRuntime({
        enabled: false,
        adminModel: '',
        envModel: '',
        keyConfigured: false,
        keySource: null,
      })
    ).toMatchObject({ enabled: false, model: 'gemini-live-1', modelSource: 'default' });
  });

  it('ends the meeting from a spoken or typed close phrase', () => {
    expect(wantsEndMeeting('Please end the meeting')).toBe(true);
    expect(wantsEndMeeting("We're done.")).toBe(true);
    expect(wantsEndMeeting('Nia, which invoices are overdue?')).toBe(false);
  });
});
