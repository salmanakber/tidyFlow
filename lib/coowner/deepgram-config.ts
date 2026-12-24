import prisma from '@/lib/prisma';
import { decryptStoredSecret, encryptSecret } from '@/lib/encrypt';

export const DEEPGRAM_KEY_SETTING = 'ai_coowner_deepgram_api_key';
export const DEEPGRAM_MODEL_SETTING = 'ai_coowner_deepgram_tts_model';

export type DeepgramKeySource = 'database' | 'environment' | null;

export type DeepgramRuntime = {
  keyConfigured: boolean;
  keySource: DeepgramKeySource;
  model: string;
};

const DEFAULT_MODEL = 'flux';

export function normalizeDeepgramApiKey(value: unknown): string {
  return String(value || '').trim();
}

export function isPlausibleDeepgramApiKey(value: unknown): boolean {
  const key = normalizeDeepgramApiKey(value);
  return key.length >= 20 && key.length <= 200 && !/\s/.test(key);
}

function envDeepgramKey(): string | null {
  const key = normalizeDeepgramApiKey(process.env.DEEPGRAM_API_KEY);
  return key || null;
}

export async function getDeepgramApiKey(): Promise<{ key: string | null; source: DeepgramKeySource }> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: DEEPGRAM_KEY_SETTING },
    select: { value: true },
  });
  const stored = decryptStoredSecret(row?.value || '');
  if (stored) return { key: stored, source: 'database' };
  const env = envDeepgramKey();
  if (env) return { key: env, source: 'environment' };
  return { key: null, source: null };
}

export async function getDeepgramRuntime(): Promise<DeepgramRuntime> {
  const [{ source }, modelRow] = await Promise.all([
    getDeepgramApiKey(),
    prisma.systemSetting.findUnique({
      where: { key: DEEPGRAM_MODEL_SETTING },
      select: { value: true },
    }),
  ]);
  return {
    keyConfigured: Boolean(source),
    keySource: source,
    model: String(modelRow?.value || '').trim() || DEFAULT_MODEL,
  };
}

export async function saveDeepgramSettings(
  input: { apiKey?: string; clearApiKey?: boolean; model?: string },
  updatedBy?: number
): Promise<DeepgramRuntime> {
  if (input.clearApiKey) {
    await prisma.systemSetting.upsert({
      where: { key: DEEPGRAM_KEY_SETTING },
      create: {
        key: DEEPGRAM_KEY_SETTING,
        value: '',
        category: 'ai_coowner',
        description: 'Encrypted Deepgram API key for AI Workforce speech',
        updatedBy: updatedBy ?? null,
      },
      update: { value: '', updatedBy: updatedBy ?? null },
    });
  } else if (input.apiKey !== undefined) {
    const key = normalizeDeepgramApiKey(input.apiKey);
    if (key) {
      if (!isPlausibleDeepgramApiKey(key)) throw new Error('Enter a valid Deepgram API key');
      await prisma.systemSetting.upsert({
        where: { key: DEEPGRAM_KEY_SETTING },
        create: {
          key: DEEPGRAM_KEY_SETTING,
          value: encryptSecret(key),
          category: 'ai_coowner',
          description: 'Encrypted Deepgram API key for AI Workforce speech',
          updatedBy: updatedBy ?? null,
        },
        update: { value: encryptSecret(key), updatedBy: updatedBy ?? null },
      });
    }
  }
  if (input.model !== undefined) {
    const raw = String(input.model || '').trim().slice(0, 80).toLowerCase();
    const model = !raw || raw === 'flux' || raw.startsWith('flux-') ? raw || DEFAULT_MODEL : DEFAULT_MODEL;
    await prisma.systemSetting.upsert({
      where: { key: DEEPGRAM_MODEL_SETTING },
      create: {
        key: DEEPGRAM_MODEL_SETTING,
        value: model,
        category: 'ai_coowner',
        description: 'Deepgram TTS model family for AI Workforce speech',
        updatedBy: updatedBy ?? null,
      },
      update: { value: model, updatedBy: updatedBy ?? null },
    });
  }
  return getDeepgramRuntime();
}

export async function testDeepgramConnection(apiKey?: string): Promise<{
  ok: boolean;
  message: string;
  audioBase64?: string;
  mimeType?: string;
}> {
  const key = normalizeDeepgramApiKey(apiKey) || (await getDeepgramApiKey()).key;
  if (!key) return { ok: false, message: 'Deepgram API key is not configured' };
  if (!isPlausibleDeepgramApiKey(key)) return { ok: false, message: 'Deepgram API key format is invalid' };
  const url = 'https://api.deepgram.com/v2/speak?model=flux-sienna-en&encoding=mp3';
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Token ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text: 'Deepgram connection test.' }),
  });
  if (response.ok) {
    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.length < 32) return { ok: false, message: 'Deepgram returned empty audio' };
    return {
      ok: true,
      message: 'Deepgram speech is working',
      audioBase64: audio.toString('base64'),
      mimeType: 'audio/mpeg',
    };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, message: 'Deepgram rejected the API key' };
  }
  const detail = await response.text().catch(() => '');
  return { ok: false, message: detail.slice(0, 180) || `Deepgram test failed (${response.status})` };
}
