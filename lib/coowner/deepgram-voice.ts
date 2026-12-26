import { normalizeAgentGender, type AgentGender } from './gender';
import { normalizeAgentLanguage } from './languages';

type VoicePair = { female: string; male: string };

const FLUX_VOICES: Record<string, VoicePair> = {
  en: { female: 'flux-sienna-en', male: 'flux-jordan-en' },
  es: { female: 'flux-carmen-es', male: 'flux-rafael-es' },
  pt: { female: 'flux-catarina-pt', male: 'flux-hugo-pt' },
  fr: { female: 'flux-camille-fr', male: 'flux-julien-fr' },
  de: { female: 'flux-janine-de', male: 'flux-benjamin-de' },
  it: { female: 'flux-sofia-it', male: 'flux-matteo-it' },
  nl: { female: 'flux-fleur-nl', male: 'flux-bram-nl' },
  pl: { female: 'flux-justyna-pl', male: 'flux-konrad-pl' },
  no: { female: 'flux-ida-no', male: 'flux-erlend-no' },
  sv: { female: 'flux-charlotta-sv', male: 'flux-axel-sv' },
  cn: { female: 'flux-lijuan-zh', male: 'flux-jian-zh' },
};

export function deepgramModelForAgent(genderInput: unknown, languageInput?: unknown): string {
  const gender = normalizeAgentGender(genderInput);
  const language = normalizeAgentLanguage(languageInput);
  const pair = FLUX_VOICES[language] || FLUX_VOICES.en;
  return gender === 'male' ? pair.male : pair.female;
}

export function deepgramFallbackModel(genderInput: unknown): string {
  return deepgramModelForAgent(genderInput, 'en');
}

export async function speakDeepgramText(input: {
  apiKey: string;
  text: string;
  gender: AgentGender;
  language?: string | null;
}): Promise<Buffer> {
  const spoken = input.text.trim();
  if (!spoken) throw new Error('Nothing to speak');
  const models = [deepgramModelForAgent(input.gender, input.language)];
  const english = deepgramFallbackModel(input.gender);
  if (!models.includes(english)) models.push(english);

  let lastError = 'Deepgram speech failed';
  for (const model of models) {
    const params = new URLSearchParams({
      model,
      encoding: 'linear16',
      container: 'wav',
      sample_rate: '24000',
    });
    const response = await fetch(`https://api.deepgram.com/v2/speak?${params.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${input.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: spoken }),
      signal: AbortSignal.timeout(Math.min(28000, 12000 + spoken.length * 12)),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      lastError = detail.slice(0, 180) || `Deepgram speech failed (${response.status})`;
      if (response.status === 401 || response.status === 403 || response.status === 429) {
        throw new Error(lastError);
      }
      continue;
    }
    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.length < 44) {
      lastError = 'Deepgram returned empty audio';
      continue;
    }
    return audio;
  }
  throw new Error(lastError);
}
