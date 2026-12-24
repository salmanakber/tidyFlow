const speakDeepgramText = jest.fn();
const getDeepgramApiKey = jest.fn();
const getAIConfig = jest.fn();
const getCoownerPlatformSettings = jest.fn();

jest.mock('@/lib/coowner/deepgram-voice', () => ({
  speakDeepgramText: (...args: unknown[]) => speakDeepgramText(...args),
}));
jest.mock('@/lib/coowner/deepgram-config', () => ({
  getDeepgramApiKey: (...args: unknown[]) => getDeepgramApiKey(...args),
}));
jest.mock('@/lib/ai/config', () => ({
  getAIConfig: (...args: unknown[]) => getAIConfig(...args),
}));
jest.mock('@/lib/coowner/platform-settings', () => ({
  getCoownerPlatformSettings: (...args: unknown[]) => getCoownerPlatformSettings(...args),
}));

import { speakCoownerText } from '@/lib/coowner/voice';

function wav() {
  const audio = Buffer.alloc(48, 2);
  audio.write('RIFF', 0);
  audio.write('WAVE', 8);
  return audio;
}

describe('AI Workforce speech provider order', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    speakDeepgramText.mockReset();
    getDeepgramApiKey.mockReset();
    getAIConfig.mockReset();
    getCoownerPlatformSettings.mockReset();
    getCoownerPlatformSettings.mockResolvedValue({
      provider: 'auto',
      groqSttModel: '',
      groqTtsModel: '',
      geminiTtsModel: '',
    });
    getAIConfig.mockResolvedValue({
      apiKey: 'groq-key',
      googleApiKey: 'gemini-key',
      googleModel: 'gemini-2.5-flash',
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('uses Deepgram first when a key is configured', async () => {
    getDeepgramApiKey.mockResolvedValue({ key: 'dg_test_key_abcdefghijklmnopqrstuvwxyz', source: 'database' });
    speakDeepgramText.mockResolvedValue(wav());

    const result = await speakCoownerText('The morning jobs are covered.', 'female', 'en');

    expect(result.provider).toBe('deepgram');
    expect(speakDeepgramText).toHaveBeenCalledWith(
      expect.objectContaining({ gender: 'female', language: 'en', text: 'The morning jobs are covered.' })
    );
  });

  it('falls back to Gemini speech when Deepgram fails', async () => {
    getDeepgramApiKey.mockResolvedValue({ key: 'dg_test_key_abcdefghijklmnopqrstuvwxyz', source: 'database' });
    speakDeepgramText.mockRejectedValue(new Error('Deepgram speech failed (503)'));
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ inlineData: { data: wav().toString('base64'), mimeType: 'audio/wav' } }] } }],
      }),
    }) as typeof fetch;

    const result = await speakCoownerText('I updated the booking.', 'male', 'en');

    expect(result.provider).toBe('google');
    expect(speakDeepgramText).toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalled();
  });

  it('uses Gemini speech when Deepgram is not configured', async () => {
    getDeepgramApiKey.mockResolvedValue({ key: null, source: null });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ inlineData: { data: wav().toString('base64'), mimeType: 'audio/wav' } }] } }],
      }),
    }) as typeof fetch;

    const result = await speakCoownerText('Ready when you are.', 'female', 'en');

    expect(result.provider).toBe('google');
    expect(speakDeepgramText).not.toHaveBeenCalled();
  });
});
