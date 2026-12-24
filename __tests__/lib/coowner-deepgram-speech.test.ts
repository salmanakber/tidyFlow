import { speakDeepgramText } from '@/lib/coowner/deepgram-voice';

describe('Deepgram speech', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('requests Flux speech for the agent gender and language', async () => {
    const wav = Buffer.alloc(64, 1);
    wav.write('RIFF', 0);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength),
    }) as typeof fetch;

    const audio = await speakDeepgramText({
      apiKey: 'dg_test_key_abcdefghijklmnopqrstuvwxyz',
      text: 'Two jobs are still open.',
      gender: 'male',
      language: 'en',
    });

    expect(audio.length).toBeGreaterThan(44);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('model=flux-jordan-en'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Token dg_test_key_abcdefghijklmnopqrstuvwxyz' }),
        body: JSON.stringify({ text: 'Two jobs are still open.' }),
      })
    );
  });

  it('falls back to the same gender in English when a language voice is unavailable', async () => {
    const wav = Buffer.alloc(64, 1);
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => 'model not found',
      })
      .mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength),
      }) as typeof fetch;

    await speakDeepgramText({
      apiKey: 'dg_test_key_abcdefghijklmnopqrstuvwxyz',
      text: 'Bonjour.',
      gender: 'female',
      language: 'fr',
    });

    expect(global.fetch).toHaveBeenNthCalledWith(1, expect.stringContaining('model=flux-camille-fr'), expect.any(Object));
    expect(global.fetch).toHaveBeenNthCalledWith(2, expect.stringContaining('model=flux-sienna-en'), expect.any(Object));
  });

  it('does not retry another voice after an auth failure', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'unauthorized',
    }) as typeof fetch;

    await expect(
      speakDeepgramText({
        apiKey: 'dg_test_key_abcdefghijklmnopqrstuvwxyz',
        text: 'Hello.',
        gender: 'female',
        language: 'es',
      })
    ).rejects.toThrow(/unauthorized/);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
