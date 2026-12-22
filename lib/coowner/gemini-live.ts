import { getAIConfig } from '@/lib/ai/config';
import { getCoownerPlatformSettings } from './platform-settings';

export const GEMINI_LIVE_MODELS = [
  'gemini-live-1',
  'gemini-3.8-live',
  'gemini-4-live',
  'gemini-2.5-flash-native-audio-preview-12-2025',
];

export type GeminiLiveSession = {
  available: boolean;
  model?: string;
  wsUrl?: string;
  reason?: string;
};

export type GeminiLiveRuntime = {
  enabled: boolean;
  model: string;
  modelSource: 'admin' | 'environment' | 'default';
  keyConfigured: boolean;
  keySource: 'database' | 'environment' | null;
};

export function resolveGeminiLiveRuntime(input: {
  enabled: boolean;
  adminModel?: string | null;
  envModel?: string | null;
  keyConfigured: boolean;
  keySource: 'database' | 'environment' | null;
}): GeminiLiveRuntime {
  const adminModel = String(input.adminModel || '').trim();
  const envModel = String(input.envModel || '').trim();
  const model = adminModel || envModel || GEMINI_LIVE_MODELS[0];
  return {
    enabled: input.enabled,
    model,
    modelSource: adminModel ? 'admin' : envModel ? 'environment' : 'default',
    keyConfigured: input.keyConfigured,
    keySource: input.keySource,
  };
}

export async function getGeminiLiveRuntime(): Promise<GeminiLiveRuntime> {
  const [settings, config] = await Promise.all([getCoownerPlatformSettings(), getAIConfig()]);
  return resolveGeminiLiveRuntime({
    enabled: settings.geminiLiveEnabled,
    adminModel: settings.geminiLiveModel,
    envModel: process.env.GEMINI_LIVE_MODEL,
    keyConfigured: Boolean(config.googleApiKey),
    keySource: config.googleKeySource,
  });
}

export function geminiLiveMintBody(model: string, now = Date.now(), vocabulary: string[] = []) {
  const customVocabulary = vocabulary.map((phrase) => String(phrase || '').trim()).filter(Boolean).slice(0, 100);
  return {
    uses: 1,
    expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 2 * 60 * 1000).toISOString(),
    bidiGenerateContentSetup: {
      model: `models/${model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
      },
      inputAudioTranscription: customVocabulary.length ? { customVocabulary } : {},
      outputAudioTranscription: {},
      sessionResumption: {},
    },
  };
}

function liveModelsToTry(preferred: string): string[] {
  return [preferred, ...GEMINI_LIVE_MODELS.filter((model) => model !== preferred)];
}

async function mintWithModel(apiKey: string, model: string, vocabulary: string[] = []): Promise<GeminiLiveSession> {
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(geminiLiveMintBody(model, Date.now(), vocabulary)),
  });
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
    model,
    wsUrl: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`,
  };
}

export const COOWNER_LIVE_WS_PATH = '/api/coowner/live';

export async function resolveGeminiLiveAvailability(): Promise<GeminiLiveSession> {
  const [runtime, config] = await Promise.all([getGeminiLiveRuntime(), getAIConfig()]);
  if (!runtime.enabled) {
    return { available: false, reason: 'Gemini Live is turned off in admin settings' };
  }
  if (!config.googleApiKey) {
    return { available: false, reason: 'Gemini key missing' };
  }
  return {
    available: true,
    model: runtime.model,
    wsUrl: COOWNER_LIVE_WS_PATH,
  };
}

export async function mintGeminiLiveSession(vocabulary: string[] = []): Promise<GeminiLiveSession> {
  const [runtime, config] = await Promise.all([getGeminiLiveRuntime(), getAIConfig()]);
  if (!runtime.enabled) {
    return { available: false, reason: 'Gemini Live is turned off in admin settings' };
  }
  if (!config.googleApiKey) {
    return { available: false, reason: 'Gemini key missing' };
  }

  let lastReason = 'Gemini Live is unavailable';
  for (const model of liveModelsToTry(runtime.model)) {
    const session = await mintWithModel(config.googleApiKey, model, vocabulary);
    if (session.available) return session;
    lastReason = session.reason || lastReason;
    if (!/not found|not supported|unknown model|invalid model/i.test(lastReason)) break;
  }
  return { available: false, reason: lastReason };
}
