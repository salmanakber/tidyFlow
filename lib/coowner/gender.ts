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

export function geminiVoiceForGender(gender: AgentGender): string {
  return gender === 'male' ? 'Charon' : 'Kore';
}
