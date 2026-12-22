import { latestNeedsYou, rankNeedsYou } from '@/lib/coowner/needs-you';
import {
  DEFAULT_VOICE_START_TIMEOUT_MS,
  lateAudioBelongsToSkippedTurn,
  shouldSkipVoice,
  voiceStartTimeoutMs,
} from '@/lib/coowner/voice-timeout';
import { voiceHint } from '@/lib/coowner/meeting-voice';
import { ownerSafeToolError, resolveTaskStatusFilter, resolveTaskStatusWrite } from '@/lib/coowner/task-status';
import { COOWNER_LIVE_WS_PATH, GEMINI_LIVE_MODELS } from '@/lib/coowner/gemini-live';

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

describe('Job status aliases', () => {
  it('maps pending jobs onto real task statuses', () => {
    expect(resolveTaskStatusFilter('pending')).toMatchObject({ kind: 'in' });
    expect(resolveTaskStatusFilter('IN_PROGRESS')).toEqual({ kind: 'one', status: 'IN_PROGRESS' });
    expect(resolveTaskStatusWrite('done')).toBe('COMPLETED');
    expect(resolveTaskStatusWrite('pending')).toBe('PLANNED');
  });

  it('hides raw Prisma errors from the owner', () => {
    expect(ownerSafeToolError('Invalid `prisma.task.findMany()` invocation: Expected TaskStatus.')).toBe('Could not read those jobs just now.');
  });

  it('keeps the current Gemini Live models available', () => {
    expect(GEMINI_LIVE_MODELS).toEqual(expect.arrayContaining(['gemini-live-1', 'gemini-3.8-live', 'gemini-4-live']));
  });

  it('relays live meeting audio through the app server', () => {
    expect(COOWNER_LIVE_WS_PATH).toBe('/api/coowner/live');
  });
});
