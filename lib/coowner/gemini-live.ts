import { getAIConfig } from '@/lib/ai/config';

export const GEMINI_LIVE_MODELS = ['gemini-live-1', 'gemini-4-live', 'gemini-2.5-flash-native-audio-preview-12-2025'];

export type GeminiLiveSession = {
  available: boolean;
  token?: string;
  model?: string;
  wsUrl?: string;
  reason?: string;
};

function liveModel(): string {
  return String(process.env.GEMINI_LIVE_MODEL || GEMINI_LIVE_MODELS[0]);
}

export async function mintGeminiLiveSession(): Promise<GeminiLiveSession> {
  const config = await getAIConfig();
  if (!config.googleApiKey) {
    return { available: false, reason: 'Gemini key missing' };
  }

  const model = liveModel();
  const now = Date.now();
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/auth_tokens?key=${config.googleApiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(now + 2 * 60 * 1000).toISOString(),
        liveConnectConstraints: {
          model: `models/${model}`,
          config: {
            responseModalities: ['AUDIO'],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
        },
      }),
    }
  );
  const json = await response.json().catch(() => ({}));
  const token = String(json?.name || json?.token || '').trim();
  if (!response.ok || !token) {
    return {
      available: false,
      reason: json?.error?.message || 'Gemini Live is unavailable',
    };
  }

  return {
    available: true,
    token,
    model,
    wsUrl: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`,
  };
}
