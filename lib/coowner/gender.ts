export type AgentGender = 'male' | 'female';

export function normalizeAgentGender(value: unknown): AgentGender {
  return String(value || '')
    .trim()
    .toLowerCase() === 'male'
    ? 'male'
    : 'female';
}

export function groqVoiceForGender(gender: AgentGender): string {
  return gender === 'male' ? 'austin' : 'hannah';
}

export const GEMINI_MEETING_VOICES = ['Kore', 'Charon', 'Zephyr', 'Puck', 'Fenrir'] as const;

export function geminiVoiceForGender(gender: AgentGender): string {
  return gender === 'male' ? 'Charon' : 'Kore';
}

export function geminiVoiceForAgent(agentId: number, gender?: AgentGender): string {
  if (gender) return geminiVoiceForGender(gender);
  if (!Number.isFinite(agentId) || agentId <= 0) return geminiVoiceForGender('female');
  return GEMINI_MEETING_VOICES[Math.abs(Math.trunc(agentId)) % GEMINI_MEETING_VOICES.length];
}
