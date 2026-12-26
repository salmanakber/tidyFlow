import { firstSpokenChunk, speechAboveFloor, spokenChunks } from '@/lib/coowner/cloud-voice';
import { deepgramModelForAgent } from '@/lib/coowner/deepgram-voice';
import { isPlausibleDeepgramApiKey } from '@/lib/coowner/deepgram-config';
import { geminiVoiceForAgent, geminiVoiceForGender, groqVoiceForGender, normalizeAgentGender } from '@/lib/coowner/gender';
import { cleanSpokenText, GEMINI_TRANSCRIBE_MODELS, pcm16ToWav, resolveVoiceModels, splitSpeechChunks } from '@/lib/coowner/voice';
import { normalizeAgentLanguage, speechLanguage, usesEnglishVoice, whisperLanguage } from '@/lib/coowner/languages';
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

  it('starts speech from the first complete sentence', () => {
    expect(firstSpokenChunk('Jobs are ready. Two still need a cleaner.')).toBe('Jobs are ready.');
    expect(spokenChunks('Jobs are ready. Two still need a cleaner.')).toEqual([
      'Jobs are ready.',
      'Two still need a cleaner.',
    ]);
  });

  it('treats speech as louder than the calibrated room floor', () => {
    expect(speechAboveFloor(0.04, 0.01)).toBe(true);
    expect(speechAboveFloor(0.01, 0.01)).toBe(false);
  });

  it('wraps raw PCM as WAV', () => {
    const wav = pcm16ToWav(Buffer.alloc(8), 24000, 1);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
  });

  it('maps agent gender to a matching spoken voice', () => {
    expect(normalizeAgentGender('male')).toBe('male');
    expect(normalizeAgentGender('female')).toBe('female');
    expect(groqVoiceForGender('male')).toBe('austin');
    expect(groqVoiceForGender('female')).toBe('hannah');
    expect(geminiVoiceForGender('male')).toBe('Charon');
    expect(geminiVoiceForGender('female')).toBe('Kore');
    expect(geminiVoiceForAgent(2)).not.toBe(geminiVoiceForAgent(3));
    expect(geminiVoiceForAgent(2, 'male')).toBe('Charon');
    expect(deepgramModelForAgent('female', 'en')).toBe('flux-sienna-en');
    expect(deepgramModelForAgent('male', 'en')).toBe('flux-jordan-en');
    expect(deepgramModelForAgent('female', 'es')).toBe('flux-carmen-es');
    expect(deepgramModelForAgent('male', 'pt')).toBe('flux-hugo-pt');
    expect(deepgramModelForAgent('female', 'cn')).toBe('flux-lijuan-zh');
    expect(deepgramModelForAgent('male', 'ar')).toBe('flux-jordan-en');
    expect(deepgramModelForAgent('female', 'ar')).toBe('flux-sienna-en');
    expect(isPlausibleDeepgramApiKey('short')).toBe(false);
    expect(isPlausibleDeepgramApiKey('dg_live_abcdefghijklmnopqrstuvwxyz')).toBe(true);
  });

  it('prefers the Gemini Live transcribe and TTS models used by the working voice stack', () => {
    expect(GEMINI_TRANSCRIBE_MODELS[0]).toBe('gemini-3.5-transcribe');
    expect(resolveVoiceModels({ env: {} }).geminiTtsModels[0]).toBe('gemini-3.8-flash-lite-tts');
  });

  it('maps platform language codes to speech and listening codes', () => {
    expect(normalizeAgentLanguage('zh')).toBe('cn');
    expect(normalizeAgentLanguage('Arabic')).toBe('en');
    expect(normalizeAgentLanguage('ar')).toBe('ar');
    expect(whisperLanguage('cn')).toBe('zh');
    expect(speechLanguage('no')).toBe('nb-NO');
    expect(usesEnglishVoice('es')).toBe(false);
    expect(usesEnglishVoice(null)).toBe(true);
  });
});
