/**
 * Talk, call, and standup use Groq Whisper/Orpheus when a Groq key is saved,
 * then Gemini speech-to-text and text-to-speech. Browser speech is only a last fallback.
 * Phone numbers and telephony stay reserved for a later calling phase.
 */
export type VoiceTranscriptEvent = {
  sessionId: string;
  text: string;
  isFinal: boolean;
};

export interface VoiceProvider {
  startSession(input: {
    agentId: number;
    companyId: number;
    language?: string;
  }): Promise<{ sessionId: string }>;
  stopSession(sessionId: string): Promise<void>;
  onTranscript(handler: (event: VoiceTranscriptEvent) => void): void;
  speak(sessionId: string, text: string): Promise<void>;
}
