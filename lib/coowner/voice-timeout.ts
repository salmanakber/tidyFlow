export const DEFAULT_VOICE_START_TIMEOUT_MS = 6000;
export const CLOUD_SPEAK_FETCH_TIMEOUT_MS = 20000;

export function voiceStartTimeoutMs(raw?: string | number | null): number {
  const value = Number(raw ?? process.env.COOWNER_VOICE_START_TIMEOUT_MS ?? DEFAULT_VOICE_START_TIMEOUT_MS);
  if (!Number.isFinite(value)) return DEFAULT_VOICE_START_TIMEOUT_MS;
  return Math.min(20000, Math.max(1000, Math.round(value)));
}

export function shouldSkipVoice(input: {
  requestedAt: number;
  startedAt: number | null;
  now: number;
  timeoutMs: number;
  failed?: boolean;
}): boolean {
  if (input.failed) return true;
  if (input.startedAt) return false;
  return input.now - input.requestedAt >= input.timeoutMs;
}

export function lateAudioBelongsToSkippedTurn(turnId: number, activeTurnId: number): boolean {
  return turnId !== activeTurnId;
}
