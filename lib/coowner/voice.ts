import { GoogleGenAI } from '@google/genai';
import { getAIConfig, type AIConfig } from '@/lib/ai/config';
import { geminiVoiceForGender, groqVoiceForGender, normalizeAgentGender, type AgentGender } from './gender';
import { getDeepgramApiKey } from './deepgram-config';
import { speakDeepgramText } from './deepgram-voice';
import { getCoownerPlatformSettings } from './platform-settings';
import { languageName, whisperLanguage } from './languages';

export type VoiceProviderId = 'deepgram' | 'groq' | 'google';

export type TranscribeResult = {
  text: string;
  provider: VoiceProviderId;
};

export type SpeakResult = {
  audio: Buffer;
  mimeType: string;
  provider: VoiceProviderId;
};

const DEFAULT_GROQ_STT_MODEL = 'whisper-large-v3-turbo';
const DEFAULT_GROQ_TTS_MODEL = 'canopylabs/orpheus-v1-english';
const GROQ_TTS_VOICE = process.env.GROQ_TTS_VOICE || 'austin';
const DEFAULT_GEMINI_TTS_MODELS = [
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts',
];
export const GEMINI_TRANSCRIBE_MODELS = [
  'gemini-3.5-transcribe',
  'gemini-2.5-flash',
  'gemini-3.8-flash',
  'gemini-2.0-flash',
];

export type VoiceModelSource = 'admin' | 'environment' | 'default';

export function resolveVoiceModels(input: {
  groqSttModel?: string | null;
  groqTtsModel?: string | null;
  geminiTtsModel?: string | null;
  env?: NodeJS.ProcessEnv;
}): {
  groqSttModel: string;
  groqTtsModel: string;
  geminiTtsModels: string[];
  groqSttSource: VoiceModelSource;
  groqTtsSource: VoiceModelSource;
  geminiTtsSource: VoiceModelSource;
} {
  const env = input.env || process.env;
  const adminStt = String(input.groqSttModel || '').trim();
  const adminTts = String(input.groqTtsModel || '').trim();
  const adminGemini = String(input.geminiTtsModel || '').trim();
  const envStt = String(env.GROQ_STT_MODEL || '').trim();
  const envTts = String(env.GROQ_TTS_MODEL || '').trim();
  const envGemini = String(env.GEMINI_TTS_MODEL || '').trim();
  const groqSttModel = adminStt || envStt || DEFAULT_GROQ_STT_MODEL;
  const groqTtsModel = adminTts || envTts || DEFAULT_GROQ_TTS_MODEL;
  const preferredGemini = adminGemini || envGemini;
  const geminiTtsModels = [preferredGemini, ...DEFAULT_GEMINI_TTS_MODELS].filter(
    (model, index, all): model is string => Boolean(model) && all.indexOf(model) === index
  );
  return {
    groqSttModel,
    groqTtsModel,
    geminiTtsModels,
    groqSttSource: adminStt ? 'admin' : envStt ? 'environment' : 'default',
    groqTtsSource: adminTts ? 'admin' : envTts ? 'environment' : 'default',
    geminiTtsSource: adminGemini ? 'admin' : envGemini ? 'environment' : 'default',
  };
}

async function currentVoiceModels() {
  const settings = await getCoownerPlatformSettings();
  return resolveVoiceModels({
    groqSttModel: settings.groqSttModel,
    groqTtsModel: settings.groqTtsModel,
    geminiTtsModel: settings.geminiTtsModel,
  });
}

const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const GROQ_TTS_CHUNK = 180;
const GEMINI_TTS_CHUNK = 700;
const DEEPGRAM_TTS_CHUNK = 1800;

export function cleanSpokenText(text: string): string {
  return String(text || '')
    .replace(/<<<UNTRUSTED_DATA>>>[\s\S]*?<<<END_UNTRUSTED_DATA>>>/g, '')
    .replace(/[#*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSpeechChunks(text: string, maxLen: number): string[] {
  const spoken = cleanSpokenText(text);
  if (!spoken) return [];
  if (spoken.length <= maxLen) return [spoken];
  const parts: string[] = [];
  let remaining = spoken;
  while (remaining.length) {
    if (remaining.length <= maxLen) {
      parts.push(remaining);
      break;
    }
    const slice = remaining.slice(0, maxLen);
    const breakAt = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('! '), slice.lastIndexOf(', '), slice.lastIndexOf(' '));
    const cut = breakAt >= Math.floor(maxLen * 0.4) ? breakAt + 1 : maxLen;
    parts.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  return parts.filter(Boolean);
}

export function pcm16ToWav(pcm: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function wavPcm(wav: Buffer): { pcm: Buffer; sampleRate: number; channels: number } | null {
  if (wav.length < 12 || wav.toString('ascii', 0, 4) !== 'RIFF') return null;
  let offset = 12;
  let channels = 1;
  let sampleRate = 24000;
  let pcm: Buffer | null = null;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ' && start + 16 <= wav.length) {
      channels = wav.readUInt16LE(start + 2) || 1;
      sampleRate = wav.readUInt32LE(start + 4) || 24000;
    } else if (id === 'data') {
      pcm = wav.subarray(start, Math.min(start + size, wav.length));
      break;
    }
    offset = start + size + (size % 2);
  }
  if (!pcm?.length) return null;
  return { pcm, sampleRate, channels };
}

function concatWavs(chunks: Buffer[]): Buffer {
  if (chunks.length === 1) return chunks[0];
  const pcmParts: Buffer[] = [];
  let sampleRate = 24000;
  let channels = 1;
  for (const wav of chunks) {
    const parsed = wavPcm(wav);
    if (!parsed) throw new Error('Could not join spoken audio chunks');
    channels = parsed.channels;
    sampleRate = parsed.sampleRate;
    pcmParts.push(parsed.pcm);
  }
  return pcm16ToWav(Buffer.concat(pcmParts), sampleRate, channels);
}

function audioFilename(mimeType: string): string {
  const mime = mimeType.toLowerCase();
  if (mime.includes('wav')) return 'speech.wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'speech.mp3';
  if (mime.includes('ogg')) return 'speech.ogg';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'speech.m4a';
  return 'speech.webm';
}

let groqVoiceBlockedUntil = 0;

function groqVoiceAvailable(config: AIConfig): boolean {
  return Boolean(config.apiKey) && Date.now() >= groqVoiceBlockedUntil;
}

function noteGroqVoiceFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/invalid api key|unauthorized|401/i.test(message)) {
    groqVoiceBlockedUntil = Date.now() + 10 * 60 * 1000;
  }
}

async function voiceProviderOrder(): Promise<Array<'groq' | 'google'>> {
  const [settings, config] = await Promise.all([getCoownerPlatformSettings(), getAIConfig()]);
  if (settings.provider === 'groq') return ['groq', 'google'];
  if (settings.provider === 'google') return ['google', 'groq'];
  if (config.googleApiKey) return ['google', 'groq'];
  const ordered = (config.providerPriority || ['groq', 'google']).filter(
    (provider): provider is 'groq' | 'google' => provider === 'groq' || provider === 'google'
  );
  return ordered.length ? ordered : ['groq', 'google'];
}

function geminiAudioClient(apiKey: string) {
  return new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
}

async function groqTranscribe(
  config: AIConfig,
  audio: Buffer,
  mimeType: string,
  language?: string | null,
  vocabulary: string[] = []
): Promise<string> {
  if (!config.apiKey) throw new Error('Groq key missing');
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mimeType || 'audio/webm' }), audioFilename(mimeType));
  const models = await currentVoiceModels();
  form.append('model', models.groqSttModel);
  form.append('response_format', 'json');
  if (language) form.append('language', whisperLanguage(language));
  if (vocabulary.length) form.append('prompt', vocabulary.slice(0, 40).join(', '));
  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}` },
    body: form,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(json?.error?.message || `Groq transcription failed (${response.status})`);
  }
  return String(json.text || '').trim();
}

async function googleTranscribe(
  config: AIConfig,
  audio: Buffer,
  mimeType: string,
  language?: string | null,
  vocabulary: string[] = []
): Promise<string> {
  if (!config.googleApiKey) throw new Error('Gemini key missing');
  try {
    const audioAi = geminiAudioClient(config.googleApiKey);
    const interaction = await audioAi.interactions.create({
      model: GEMINI_TRANSCRIBE_MODELS[0],
      input: [
        { type: 'audio', data: audio.toString('base64'), mime_type: mimeType || 'audio/webm' },
        {
          type: 'text',
          text: `${language ? `Transcribe the spoken message accurately in ${languageName(language)}.` : 'Transcribe the speaker accurately. Output only the spoken words.'}${vocabulary.length ? ` Prefer these names when they match the audio: ${vocabulary.slice(0, 40).join(', ')}.` : ''}`,
        },
      ],
      store: false,
    } as never);
    const text = String((interaction as { output_text?: string }).output_text || '').trim();
    if (text) return text;
  } catch {
    // Fall through to the generateContent path if the Interactions API rejects this clip.
  }
  const models = [...GEMINI_TRANSCRIBE_MODELS, config.googleModel].filter(
    (model, index, all): model is string => Boolean(model) && all.indexOf(model) === index
  );
  let lastError = 'Gemini transcription failed';
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.googleApiKey}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { inlineData: { mimeType: mimeType || 'audio/webm', data: audio.toString('base64') } },
              { text: `${language ? `Transcribe the spoken message accurately in ${languageName(language)}.` : 'Transcribe the spoken message accurately.'} Return ONLY the plain spoken transcript without quotes or commentary.${vocabulary.length ? ` Prefer these names when they match the audio: ${vocabulary.slice(0, 40).join(', ')}.` : ''}` },
            ],
          },
        ],
      }),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      lastError = json?.error?.message || `Gemini transcription failed (${response.status})`;
      continue;
    }
    const text = String(json?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join(' ') || '').trim();
    if (text) return text;
    lastError = 'Gemini returned an empty transcript';
  }
  throw new Error(lastError);
}

async function groqSpeakChunk(config: AIConfig, text: string, gender: AgentGender): Promise<Buffer> {
  if (!config.apiKey) throw new Error('Groq key missing');
  const response = await fetch('https://api.groq.com/openai/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: (await currentVoiceModels()).groqTtsModel,
      voice: groqVoiceForGender(gender) || GROQ_TTS_VOICE,
      input: text,
      response_format: 'wav',
    }),
  });
  if (!response.ok) {
    const json = await response.json().catch(() => ({}));
    throw new Error(json?.error?.message || `Groq speech failed (${response.status})`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function decodeGeminiAudio(json: any): { audio: Buffer; mimeType: string } {
  const part =
    json?.candidates?.[0]?.content?.parts?.find((item: any) => item?.inlineData?.data || item?.inline_data?.data) ||
    json?.candidates?.[0]?.content?.parts?.[0];
  const inline = part?.inlineData || part?.inline_data;
  const data = inline?.data;
  if (!data) throw new Error('Gemini speech returned no audio');
  const mimeType = String(inline?.mimeType || inline?.mime_type || 'audio/wav');
  const raw = Buffer.from(data, 'base64');
  if (raw.toString('ascii', 0, 4) === 'RIFF' || /wav|mpeg|mp3|ogg|webm/i.test(mimeType)) {
    return { audio: raw, mimeType: /mpeg|mp3/i.test(mimeType) ? 'audio/mpeg' : mimeType.includes('wav') || raw.toString('ascii', 0, 4) === 'RIFF' ? 'audio/wav' : mimeType };
  }
  const rateMatch = mimeType.match(/rate=(\d+)/i);
  return { audio: pcm16ToWav(raw, rateMatch ? Number(rateMatch[1]) : 24000), mimeType: 'audio/wav' };
}

async function googleSpeakChunk(config: AIConfig, text: string, gender: AgentGender, voiceName?: string): Promise<Buffer> {
  if (!config.googleApiKey) throw new Error('Gemini key missing');
  const voice = voiceName || geminiVoiceForGender(gender);
  const spoken = text.trim().slice(0, 700);
  let lastError = 'Gemini speech failed';
  const models = await currentVoiceModels();
  try {
    const audioAi = geminiAudioClient(config.googleApiKey);
    const interaction = await audioAi.interactions.create({
      model: models.geminiTtsModels[0],
      input: [
        {
          type: 'text',
          text: spoken,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Natural, warm, conversational colleague speaking on a live meeting',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [{ language: 'en-US', voice }],
      },
      store: false,
    } as never);
    const audio = (interaction as { output_audio?: { data?: string; mime_type?: string } }).output_audio;
    if (audio?.data) {
      return decodeGeminiAudio({
        candidates: [{ content: { parts: [{ inlineData: { data: audio.data, mimeType: audio.mime_type || 'audio/wav' } }] } }],
      }).audio;
    }
  } catch (error) {
    lastError = error instanceof Error ? error.message : lastError;
  }
  for (const model of models.geminiTtsModels) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.googleApiKey}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: spoken,
                speechMetadata: {
                  style: gender === 'male'
                    ? 'Warm, calm male operations lead speaking naturally and clearly'
                    : 'Warm, clear female operations lead speaking naturally and clearly',
                },
              },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
          },
        },
      }),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      lastError = json?.error?.message || `Gemini speech failed (${response.status})`;
      continue;
    }
    try {
      return decodeGeminiAudio(json).audio;
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }
  throw new Error(lastError);
}

export async function transcribeCoownerAudio(
  audio: Buffer,
  mimeType: string,
  language?: string | null,
  vocabulary: string[] = []
): Promise<TranscribeResult> {
  if (!audio.length) throw new Error('No audio was recorded');
  if (audio.length > MAX_AUDIO_BYTES) throw new Error('That recording is too long');
  const config = await getAIConfig();
  const order = (await voiceProviderOrder()).filter((provider) => provider !== 'groq' || groqVoiceAvailable(config));
  const errors: string[] = [];
  for (const provider of order) {
    try {
      const text =
        provider === 'groq'
          ? await groqTranscribe(config, audio, mimeType, language, vocabulary)
          : await googleTranscribe(config, audio, mimeType, language, vocabulary);
      if (text) return { text, provider };
      errors.push(`${provider} returned an empty transcript`);
    } catch (error) {
      if (provider === 'groq') noteGroqVoiceFailure(error);
      errors.push(error instanceof Error ? error.message : `${provider} transcription failed`);
    }
  }
  throw new Error(errors.filter(Boolean).join(' · ') || 'Voice transcription is unavailable');
}

let deepgramSpeechBlockedUntil = 0;

function noteDeepgramSpeechFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/invalid|unauthorized|rejected|401|403/i.test(message)) {
    deepgramSpeechBlockedUntil = Date.now() + 10 * 60 * 1000;
  } else if (/429|rate limit|too many requests/i.test(message)) {
    deepgramSpeechBlockedUntil = Date.now() + 30 * 1000;
  }
}

async function speakProviderOrder(): Promise<Array<'deepgram' | 'google'>> {
  const deepgram = await getDeepgramApiKey();
  if (deepgram.key && Date.now() >= deepgramSpeechBlockedUntil) return ['deepgram', 'google'];
  return ['google'];
}

export async function speakCoownerText(
  text: string,
  genderInput?: unknown,
  language?: string | null,
  voiceName?: string | null
): Promise<SpeakResult> {
  const spoken = cleanSpokenText(text);
  if (!spoken) throw new Error('Nothing to speak');
  const gender = normalizeAgentGender(genderInput);
  const geminiVoice = geminiVoiceForGender(gender);
  void voiceName;
  const [config, deepgram] = await Promise.all([getAIConfig(), getDeepgramApiKey()]);
  const errors: string[] = [];
  for (const provider of await speakProviderOrder()) {
    try {
      const chunks = splitSpeechChunks(spoken, provider === 'deepgram' ? DEEPGRAM_TTS_CHUNK : GEMINI_TTS_CHUNK);
      const audioChunks: Buffer[] = [];
      for (const chunk of chunks) {
        if (provider === 'deepgram') {
          if (!deepgram.key) throw new Error('Deepgram key missing');
          audioChunks.push(await speakDeepgramText({ apiKey: deepgram.key, text: chunk, gender, language }));
        } else {
          audioChunks.push(await googleSpeakChunk(config, chunk, gender, geminiVoice));
        }
      }
      const wavs = audioChunks.filter((chunk) => chunk.length > 44 && chunk.toString('ascii', 0, 4) === 'RIFF');
      if (wavs.length !== audioChunks.length) {
        throw new Error(`${provider} returned audio that was not WAV`);
      }
      return { audio: concatWavs(wavs), mimeType: 'audio/wav', provider };
    } catch (error) {
      if (provider === 'deepgram') noteDeepgramSpeechFailure(error);
      errors.push(error instanceof Error ? error.message : `${provider} speech failed`);
    }
  }
  throw new Error(errors.filter(Boolean).join(' · ') || 'Voice playback is unavailable');
}

export async function coownerVoiceAvailable(): Promise<boolean> {
  const [config, deepgram] = await Promise.all([getAIConfig(), getDeepgramApiKey()]);
  return Boolean(deepgram.key || config.googleApiKey || config.apiKey);
}
