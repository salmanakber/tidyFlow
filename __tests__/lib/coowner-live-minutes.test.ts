import { applyLiveSeconds, liveMinutesForPlan, snapshotFromUsage } from '@/lib/coowner/live-minutes';

describe('AI Workforce live minutes', () => {
  it('gives Standard 120 minutes and Premium 300 minutes', () => {
    expect(liveMinutesForPlan('STANDARD')).toBe(120);
    expect(liveMinutesForPlan('PREMIUM')).toBe(300);
    expect(liveMinutesForPlan('STARTUP')).toBe(0);
    expect(liveMinutesForPlan('PREMIUM', 180)).toBe(180);
  });

  it('uses included minutes before purchased extra minutes', () => {
    const first = applyLiveSeconds({
      includedMinutes: 120,
      usedSeconds: 0,
      extraSeconds: 1800,
      deltaSeconds: 90,
    });
    expect(first.usedSeconds).toBe(90);
    expect(first.extraSeconds).toBe(1800);
    expect(first.remainingSeconds).toBe(120 * 60 - 90 + 1800);

    const overflow = applyLiveSeconds({
      includedMinutes: 120,
      usedSeconds: 120 * 60 - 10,
      extraSeconds: 1800,
      deltaSeconds: 25,
    });
    expect(overflow.usedSeconds).toBe(120 * 60 + 15);
    expect(overflow.extraSeconds).toBe(1785);
    expect(overflow.exceeded).toBe(false);
  });

  it('stops when included and extra minutes are gone', () => {
    const done = applyLiveSeconds({
      includedMinutes: 1,
      usedSeconds: 50,
      extraSeconds: 5,
      deltaSeconds: 20,
    });
    expect(done.consumedSeconds).toBe(15);
    expect(done.remainingSeconds).toBe(0);
    expect(done.exceeded).toBe(true);
    expect(snapshotFromUsage({ includedMinutes: 120, usedSeconds: 120 * 60, extraSeconds: 0 }).exceeded).toBe(true);
  });
});
