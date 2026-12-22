import { latestNeedsYou, rankNeedsYou } from '@/lib/coowner/needs-you';
import {
  DEFAULT_VOICE_START_TIMEOUT_MS,
  lateAudioBelongsToSkippedTurn,
  shouldSkipVoice,
  voiceStartTimeoutMs,
} from '@/lib/coowner/voice-timeout';
import { voiceHint } from '@/lib/coowner/meeting-voice';

describe('Meeting voice session rules', () => {
  it('uses a configurable 6 second start timeout', () => {
    expect(DEFAULT_VOICE_START_TIMEOUT_MS).toBe(6000);
    expect(voiceStartTimeoutMs(undefined)).toBe(6000);
    expect(voiceStartTimeoutMs('4500')).toBe(4500);
    expect(voiceStartTimeoutMs('200')).toBe(1000);
  });

  it('skips voice when audio never starts, and keeps waiting after audio starts', () => {
    expect(shouldSkipVoice({ requestedAt: 0, startedAt: null, now: 5999, timeoutMs: 6000 })).toBe(false);
    expect(shouldSkipVoice({ requestedAt: 0, startedAt: null, now: 6000, timeoutMs: 6000 })).toBe(true);
    expect(shouldSkipVoice({ requestedAt: 0, startedAt: 1200, now: 9000, timeoutMs: 6000 })).toBe(false);
    expect(shouldSkipVoice({ requestedAt: 0, startedAt: null, now: 100, timeoutMs: 6000, failed: true })).toBe(true);
  });

  it('discards late audio from a skipped turn', () => {
    expect(lateAudioBelongsToSkippedTurn(3, 4)).toBe(true);
    expect(lateAudioBelongsToSkippedTurn(4, 4)).toBe(false);
  });

  it('opens the next speaker with that agent voice and a short context summary', () => {
    expect(voiceHint({ agentName: 'Nia', gender: 'female', contextSummary: 'Owner asked about overdue invoices.' })).toContain('Nia');
    expect(voiceHint({ agentName: 'Nia', gender: 'male', contextSummary: 'Owner asked about overdue invoices.' })).toContain('male voice');
    expect(voiceHint({ agentName: 'Nia', gender: 'female', contextSummary: 'Owner asked about overdue invoices.' })).toContain('overdue invoices');
  });
});

describe('Needs you ranking', () => {
  it('shows the three most urgent pending items and a full count', () => {
    const ranked = latestNeedsYou(
      [
        { id: 1, action: { riskTier: 'low' } },
        { id: 2, action: { riskTier: 'high' } },
      ],
      [
        { id: 10, severity: 'high' },
        { id: 11, severity: 'low' },
        { id: 12, severity: 'medium' },
      ],
      3
    );
    expect(ranked.count).toBe(5);
    expect(ranked.items).toHaveLength(3);
    expect(ranked.items[0]).toMatchObject({ kind: 'approval', id: 2 });
    expect(rankNeedsYou([], [{ id: 11, severity: 'low' }, { id: 10, severity: 'high' }])[0].id).toBe(10);
  });
});
