import { cleanSpokenText, pcm16ToWav, splitSpeechChunks } from '@/lib/coowner/voice';
import { isAiCoownerGloballyEnabled } from '@/lib/coowner/flags';

describe('AI Workforce voice helpers', () => {
  it('keeps the env kill switch on unless it is explicitly false', () => {
    expect(isAiCoownerGloballyEnabled({ NODE_ENV: 'test' })).toBe(true);
    expect(isAiCoownerGloballyEnabled({ NODE_ENV: 'test', AI_COOWNER_ENABLED: 'true' })).toBe(true);
    expect(isAiCoownerGloballyEnabled({ NODE_ENV: 'test', AI_COOWNER_ENABLED: 'false' })).toBe(false);
  });

  it('splits long spoken replies into provider-sized chunks', () => {
    const chunks = splitSpeechChunks(
      'Today we finished twelve jobs. Two bookings still need a cleaner. Would you like the report emailed?',
      40
    );
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toContain('twelve jobs');
  });

  it('strips markup before speaking', () => {
    expect(cleanSpokenText('**Hello** `there`')).toBe('Hello there');
  });

  it('wraps raw PCM as WAV', () => {
    const wav = pcm16ToWav(Buffer.alloc(8), 24000, 1);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
  });
});
