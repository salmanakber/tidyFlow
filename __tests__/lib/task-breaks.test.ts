import { currentSessionBreaks, normalizeBreakTag } from '@/lib/task-breaks';

describe('task break tags', () => {
  it('keeps allowed tags and stores unknown or empty values as untagged', () => {
    expect(normalizeBreakTag('Short Rest')).toBe('Short Rest');
    expect(normalizeBreakTag('Lunch Break')).toBe('Lunch Break');
    expect(normalizeBreakTag('Supply / Key Run')).toBe('Supply / Key Run');
    expect(normalizeBreakTag('Coffee')).toBeNull();
    expect(normalizeBreakTag('')).toBeNull();
    expect(normalizeBreakTag(undefined)).toBeNull();
  });

  it('shows only current session breaks after restart', () => {
    const breaks = [
      { id: 1, startedAt: '2026-12-28T10:15:00.000Z' },
      { id: 2, startedAt: '2026-12-28T13:10:00.000Z' },
    ];
    expect(currentSessionBreaks(breaks, '2026-12-28T13:00:00.000Z')).toEqual([
      { id: 2, startedAt: '2026-12-28T13:10:00.000Z' },
    ]);
    expect(currentSessionBreaks(breaks, null)).toEqual([]);
  });
});
