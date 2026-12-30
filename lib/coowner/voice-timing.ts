export type VoiceTurnStep =
  | 'user_stopped'
  | 'stt_done'
  | 'gemini_first_token'
  | 'speak_sent'
  | 'tts_first_audio'
  | 'playback_start';

export type VoiceTurnTiming = {
  turnId: string;
  startedAt: number;
  marks: Partial<Record<VoiceTurnStep, number>>;
};

export function startVoiceTurnTiming(turnId: string, now = Date.now()): VoiceTurnTiming {
  const timing: VoiceTurnTiming = { turnId, startedAt: now, marks: { user_stopped: now } };
  logVoiceTurnStep(timing, 'user_stopped', now);
  return timing;
}

export function logVoiceTurnStep(timing: VoiceTurnTiming, step: VoiceTurnStep, now = Date.now()): VoiceTurnTiming {
  if (timing.marks[step] == null) timing.marks[step] = now;
  const elapsed = now - timing.startedAt;
  const fromStop = timing.marks.user_stopped != null ? now - timing.marks.user_stopped : elapsed;
  console.info('[AI Workforce][voice-turn]', {
    turnId: timing.turnId,
    step,
    elapsedMs: elapsed,
    sinceUserStoppedMs: fromStop,
  });
  return timing;
}

export function voiceTurnDurations(timing: VoiceTurnTiming): Record<string, number | null> {
  const at = (step: VoiceTurnStep) => timing.marks[step] ?? null;
  const delta = (from: VoiceTurnStep, to: VoiceTurnStep) => {
    const start = at(from);
    const end = at(to);
    return start != null && end != null ? end - start : null;
  };
  return {
    sttMs: delta('user_stopped', 'stt_done'),
    geminiFirstTokenMs: delta('stt_done', 'gemini_first_token'),
    ttsFirstAudioMs: delta('gemini_first_token', 'tts_first_audio'),
    playbackStartMs: delta('user_stopped', 'playback_start'),
    firstAudioAfterStopMs: delta('user_stopped', 'tts_first_audio'),
  };
}
