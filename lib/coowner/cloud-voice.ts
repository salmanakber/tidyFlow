import { getCoownerAuthHeaders } from '@/lib/coowner/client';
import {
  createSpeechRecognition,
  speakText as speakBrowser,
  speechSupported,
  stopSpeaking as stopBrowserSpeaking,
} from '@/lib/coowner/browser-voice';
import { speechLanguage } from '@/lib/coowner/languages';
import { CLOUD_SPEAK_FETCH_TIMEOUT_MS } from '@/lib/coowner/voice-timeout';
import { getActiveVoiceChannel } from '@/lib/coowner/voice-channel';
import { stopPcmPlayback } from '@/lib/coowner/pcm-player';
import { isIgnorableSpeech } from '@/lib/coowner/speech-filter';
import { createByteCounter, voiceDiag } from '@/lib/coowner/voice-diag';

let currentAudio: HTMLAudioElement | null = null;
let currentUtteranceStop: ((discard?: boolean) => void) | null = null;
let speakGeneration = 0;
let speakAbort: AbortController | null = null;

export function microphoneSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined';
}

export function voiceInputSupported(): boolean {
  return microphoneSupported() || speechSupported();
}

function pickMimeType(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

async function transcribeBlob(blob: Blob, options?: { agentId?: number | null; language?: string | null; turnId?: number }): Promise<string> {
  const body = new FormData();
  body.append('source', 'owner');
  if (options?.turnId != null) body.append('turnId', String(options.turnId));
  body.append('audio', blob, blob.type.includes('mp4') ? 'speech.mp4' : 'speech.webm');
  if (options?.agentId) body.append('agentId', String(options.agentId));
  if (options?.language) body.append('language', options.language);
  const res = await fetch('/api/coowner/voice/transcribe', {
    method: 'POST',
    headers: getCoownerAuthHeaders(),
    body,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || 'Could not transcribe that recording');
  }
  if (options?.turnId != null && (json.data?.turnId !== options.turnId ||
      json.data?.source !== 'owner' || json.data?.agentId != null)) return '';
  return String(json.data?.text || '').trim();
}

function rmsLevel(analyser: AnalyserNode, buffer: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const value = (buffer[i] - 128) / 128;
    sum += value * value;
  }
  return Math.sqrt(sum / buffer.length);
}

export function speechAboveFloor(level: number, noiseFloor: number): boolean {
  return level >= Math.max(0.012, noiseFloor * 2.8);
}

let sharedStream: MediaStream | null = null;
let sharedContext: AudioContext | null = null;

async function getCallStream(): Promise<MediaStream> {
  if (sharedStream && sharedStream.getTracks().some((track) => track.readyState === 'live')) {
    return sharedStream;
  }
  voiceDiag('mic_permission_request', {
    protocol: typeof window !== 'undefined' ? window.location.protocol : '',
    host: typeof window !== 'undefined' ? window.location.host : '',
    secure: typeof window !== 'undefined' ? window.isSecureContext : null,
  });
  try {
    sharedStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    const track = sharedStream.getAudioTracks()[0];
    voiceDiag('mic_permission_granted', {
      label: track?.label || '',
      enabled: track?.enabled ?? null,
      muted: track?.muted ?? null,
      readyState: track?.readyState || '',
    });
  } catch (error) {
    voiceDiag('mic_permission_denied', { reason: error instanceof Error ? error.message : 'getUserMedia failed' });
    throw error;
  }
  return sharedStream;
}

function getCallContext(): AudioContext {
  if (!sharedContext || sharedContext.state === 'closed') {
    sharedContext = new AudioContext();
  }
  return sharedContext;
}

export function releaseCallAudio() {
  stopVoiceCapture(true);
  sharedStream?.getTracks().forEach((track) => track.stop());
  sharedStream = null;
  if (sharedContext && sharedContext.state !== 'closed') {
    void sharedContext.close().catch(() => undefined);
  }
  sharedContext = null;
}

export async function captureSpeech(options?: {
  turnId?: number;
  maxMs?: number;
  silenceMs?: number;
  waitForSpeechMs?: number;
  keepMicOpen?: boolean;
  onLevel?: (level: number) => void;
  onSpeechStart?: () => void;
  agentId?: number | null;
  language?: string | null;
  onCaptureEnd?: () => void;
}): Promise<string> {
  if (!microphoneSupported()) {
    throw new Error('This browser cannot record from the microphone.');
  }
  const stream = options?.keepMicOpen ? await getCallStream() : await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const mimeType = pickMimeType();
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];
  const audioContext = options?.keepMicOpen ? getCallContext() : new AudioContext();
  if (audioContext.state === 'suspended') await audioContext.resume().catch(() => undefined);
  const source = audioContext.createMediaStreamSource(stream);
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const samples = new Uint8Array(new ArrayBuffer(analyser.fftSize));
  const maxMs = options?.maxMs ?? 28000;
  const silenceMs = options?.silenceMs ?? 1600;
  const waitForSpeechMs = options?.waitForSpeechMs ?? 18000;
  let heardSpeech = false;
  let silentFor = 0;
  let lastTick = Date.now();
  let stopped = false;
  let timer = 0;
  let noiseFloor = 0.008;
  let calibrated = 0;
  const startedAt = Date.now();

  const cleanup = () => {
    if (timer) window.clearInterval(timer);
    try {
      source.disconnect();
    } catch {
      /* already disconnected */
    }
    if (!options?.keepMicOpen) {
      stream.getTracks().forEach((track) => track.stop());
      void audioContext.close().catch(() => undefined);
    }
  };

  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onerror = () => {
      cleanup();
      reject(new Error('Microphone recording failed'));
    };
    recorder.onstop = () => {
      cleanup();
      resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
    };
  });

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (recorder.state !== 'inactive') recorder.stop();
  };

  voiceDiag('mic_fallback_recorder', {
    mimeType: recorder.mimeType || mimeType || 'default',
    audioContextState: audioContext.state,
    nativeSampleRate: audioContext.sampleRate,
  });
  recorder.start(200);
  timer = window.setInterval(() => {
    const now = Date.now();
    const delta = now - lastTick;
    lastTick = now;
    const level = rmsLevel(analyser, samples);
    options?.onLevel?.(level);
    if (!heardSpeech && now - startedAt < 450) {
      noiseFloor = Math.max(noiseFloor * 0.7 + level * 0.3, 0.004);
      calibrated += 1;
      return;
    }
    if (!heardSpeech && calibrated > 0) {
      noiseFloor = Math.min(0.03, noiseFloor * 0.95 + Math.min(level, noiseFloor) * 0.05);
    }
    if (speechAboveFloor(level, noiseFloor)) {
      if (!heardSpeech) options?.onSpeechStart?.();
      heardSpeech = true;
      silentFor = 0;
    } else if (heardSpeech) {
      silentFor += delta;
    }
    const waitedTooLong = !heardSpeech && now - startedAt >= waitForSpeechMs;
    if ((heardSpeech && silentFor >= silenceMs) || now - startedAt >= maxMs || waitedTooLong) {
      stop();
    }
  }, 80);

  let discarded = false;
  const finishCapture = (discard = false) => {
    discarded = discard;
    stop();
  };
  currentUtteranceStop = finishCapture;

  try {
    const blob = await finished;
    if (currentUtteranceStop === finishCapture) currentUtteranceStop = null;
    if (discarded || !heardSpeech || blob.size < 800) return '';
    options?.onCaptureEnd?.();
    return await transcribeBlob(blob, options);
  } catch (error) {
    cleanup();
    if (currentUtteranceStop === finishCapture) currentUtteranceStop = null;
    if (discarded) return '';
    throw error;
  }
}

function listenWithBrowser(language?: string | null): Promise<string> {
  return new Promise((resolve, reject) => {
    const rec = createSpeechRecognition(language ? speechLanguage(language) : null);
    if (!rec) {
      reject(new Error('Speech recognition is not available in this browser.'));
      return;
    }
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      resolve(String(last?.[0]?.transcript || '').trim());
    };
    rec.onerror = (event) => {
      reject(new Error(event.error === 'not-allowed' ? 'Microphone permission is needed to talk.' : 'I missed that. Try speaking again.'));
    };
    rec.onend = () => undefined;
    currentUtteranceStop = () => rec.stop();
    rec.start();
  });
}

async function streamMicToVoiceChannel(options?: {
  onLevel?: (level: number) => void;
  onSpeechStart?: () => void;
  keepMicOpen?: boolean;
}): Promise<() => void> {
  const channel = getActiveVoiceChannel();
  if (!channel?.connected) throw new Error('Voice channel unavailable');
  const stream = options?.keepMicOpen ? await getCallStream() : await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const audioContext = options?.keepMicOpen ? getCallContext() : new AudioContext();
  if (audioContext.state === 'suspended') await audioContext.resume().catch(() => undefined);
  voiceDiag('mic_audio_context', {
    state: audioContext.state,
    nativeSampleRate: audioContext.sampleRate,
    targetSampleRate: 16000,
    format: 'pcm_s16le',
    path: 'streaming',
    restarted: Boolean(options?.keepMicOpen),
  });
  voiceDiag('mic_capture_start', { audioContextState: audioContext.state, keepMicOpen: Boolean(options?.keepMicOpen) });
  const source = audioContext.createMediaStreamSource(stream);
  const processor = audioContext.createScriptProcessor(512, 1, 1);
  const pcmCounter = createByteCounter('browser_pcm_captured');
  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);
    const ratio = audioContext.sampleRate / 16000;
    const length = Math.max(1, Math.round(input.length / ratio));
    const pcm = new Int16Array(length);
    let sum = 0;
    for (let i = 0; i < length; i += 1) {
      const sample = Math.max(-1, Math.min(1, input[Math.min(input.length - 1, Math.floor(i * ratio))] || 0));
      pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      sum += sample * sample;
    }
    options?.onLevel?.(Math.sqrt(sum / length));
    pcmCounter.add(pcm.byteLength);
    channel.sendPcm(pcm.buffer);
  };
  source.connect(processor);
  processor.connect(audioContext.destination);
  return () => {
    pcmCounter.flush({ nativeSampleRate: audioContext.sampleRate, targetSampleRate: 16000 });
    try { source.disconnect(); } catch { /* ignore */ }
    try { processor.disconnect(); } catch { /* ignore */ }
    if (!options?.keepMicOpen) {
      stream.getTracks().forEach((track) => track.stop());
      void audioContext.close().catch(() => undefined);
    }
  };
}

export async function listenForSpeech(options?: {
  turnId?: number;
  maxMs?: number;
  silenceMs?: number;
  waitForSpeechMs?: number;
  keepMicOpen?: boolean;
  onLevel?: (level: number) => void;
  onSpeechStart?: () => void;
  agentId?: number | null;
  language?: string | null;
  onCaptureEnd?: () => void;
}): Promise<string> {
  const channel = getActiveVoiceChannel();
  if (channel?.connected && microphoneSupported()) {
    voiceDiag('listen_path', { path: 'deepgram_pcm_stream', channelConnected: true });
    const stop = await streamMicToVoiceChannel(options);
    const previousStart = channel.handlers.onSpeechStart;
    channel.handlers.onSpeechStart = () => {
      previousStart?.();
      options?.onSpeechStart?.();
    };
    try {
      const text = await Promise.race([
        channel.waitForSpeech(),
        new Promise<string>((resolve) => window.setTimeout(() => resolve(''), options?.maxMs ?? 28000)),
      ]);
      options?.onCaptureEnd?.();
      return isIgnorableSpeech(text) ? '' : text;
    } finally {
      channel.handlers.onSpeechStart = previousStart;
      stop();
      voiceDiag('mic_capture_stopped', { reason: 'listen turn finished' });
    }
  }
  if (getActiveVoiceChannel()?.connected) {
    voiceDiag('listen_path', { path: 'deepgram_required_but_mic_unavailable' });
    return '';
  }
  if (microphoneSupported()) {
    try {
      voiceDiag('listen_path', { path: 'fallback_mediarecorder', mimeHint: 'webm/opus_or_mp4' });
      const text = await captureSpeech({ ...options, silenceMs: options?.silenceMs ?? 700 });
      if (text) return text;
      return '';
    } catch (error) {
      if (!speechSupported()) throw error;
    }
  }
  if (speechSupported()) {
    options?.onCaptureEnd?.();
    return listenWithBrowser(options?.language);
  }
  throw new Error('Voice needs a microphone in this browser.');
}

export function stopVoiceCapture(discard = false) {
  currentUtteranceStop?.(discard);
  currentUtteranceStop = null;
}

export async function getMeetingMicStream(): Promise<MediaStream> {
  return getCallStream();
}

export function watchForBargeIn(onBargeIn: () => void): () => void {
  let stopped = false;
  let timer = 0;
  let disconnect: (() => void) | undefined;
  let voicedFor = 0;
  let lastTick = Date.now();
  const armedAt = Date.now() + 900;
  void (async () => {
    if (!microphoneSupported()) return;
    const stream = await getCallStream();
    if (stopped) return;
    const audioContext = getCallContext();
    if (audioContext.state === 'suspended') await audioContext.resume().catch(() => undefined);
    if (stopped) return;
    const source = audioContext.createMediaStreamSource(stream);
    disconnect = () => source.disconnect();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    const samples = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    timer = window.setInterval(() => {
      if (stopped) return;
      const now = Date.now();
      const delta = now - lastTick;
      lastTick = now;
      if (now < armedAt) return;
      const level = rmsLevel(analyser, samples);
      if (level >= 0.055) voicedFor += delta;
      else voicedFor = Math.max(0, voicedFor - delta);
      if (voicedFor >= 640) {
        stopped = true;
        window.clearInterval(timer);
        disconnect?.();
        disconnect = undefined;
        onBargeIn();
      }
    }, 80);
  })().catch(() => undefined);

  return () => {
    stopped = true;
    if (timer) window.clearInterval(timer);
    disconnect?.();
    disconnect = undefined;
  };
}

function captionThrough(text: string, ratio: number): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return text;
  const count = Math.max(1, Math.min(words.length, Math.ceil(words.length * Math.min(1, ratio + 0.12))));
  return words.slice(0, count).join(' ');
}

type SpeakOptions = {
  turnId?: number;
  agentId?: number | null;
  gender?: string | null;
  language?: string | null;
  onStart?: () => void;
  onCaption?: (visible: string) => void;
  startTimeoutMs?: number;
  throwOnError?: boolean;
  signal?: AbortSignal;
  holdCaption?: boolean;
};

const speakCache = new Map<string, Promise<Blob>>();

function speakKey(text: string, options?: SpeakOptions) {
  return `${options?.turnId ?? ''}|${options?.agentId || 0}|${options?.gender || ''}|${options?.language || ''}|${text}`;
}

async function requestSpeakBlob(text: string, options?: SpeakOptions): Promise<Blob> {
  const res = await fetch('/api/coowner/voice/speak', {
    method: 'POST',
    headers: { ...getCoownerAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      source: 'agent',
      turnId: options?.turnId,
      agentId: options?.agentId || undefined,
      gender: options?.gender || undefined,
      language: options?.language || undefined,
    }),
    signal: options?.signal,
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.message || 'Could not play the spoken reply');
  }
  if (options?.turnId != null && (res.headers.get('X-Voice-Source') !== 'agent' ||
      res.headers.get('X-Voice-Turn') !== String(options.turnId) ||
      res.headers.get('X-Voice-Agent') !== String(options.agentId))) {
    throw new Error('Unexpected voice turn');
  }
  return res.blob();
}

export function firstSpokenChunk(text: string): string {
  const spoken = String(text || '').trim();
  const match = spoken.match(/^(.+?[.!?])(?:\s+|$)/);
  if (match && match[1].length >= 12 && match[1].length < spoken.length) return match[1];
  return spoken;
}

export function spokenChunks(text: string): string[] {
  const spoken = String(text || '').trim();
  if (!spoken) return [];
  const parts = spoken.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((part) => part.trim()).filter(Boolean) || [spoken];
  const chunks: string[] = [];
  for (const part of parts) {
    if (part.length <= 180) {
      chunks.push(part);
      continue;
    }
    let remaining = part;
    while (remaining.length > 180) {
      const slice = remaining.slice(0, 180);
      const breakAt = Math.max(slice.lastIndexOf(' '), 80);
      chunks.push(remaining.slice(0, breakAt).trim());
      remaining = remaining.slice(breakAt).trim();
    }
    if (remaining) chunks.push(remaining);
  }
  return chunks;
}

export function prefetchSpeak(text: string, options?: SpeakOptions) {
  const spoken = String(text || '').trim();
  if (!spoken) return;
  const key = speakKey(spoken, options);
  if (!speakCache.has(key)) {
    speakCache.set(
      key,
      requestSpeakBlob(spoken, { ...options, signal: options?.signal }).catch((error) => {
        speakCache.delete(key);
        throw error;
      })
    );
  }
}

export function prefetchSpeakLead(text: string, options?: SpeakOptions) {
  const spoken = String(text || '').trim();
  if (!spoken) return;
  if (getActiveVoiceChannel()?.connected) return;
  if (/[.!?]$/.test(spoken) || spoken.length >= 48) prefetchSpeak(spoken, options);
}

function haltPlayback(clearCache: boolean) {
  speakGeneration += 1;
  speakAbort?.abort();
  speakAbort = null;
  if (clearCache) speakCache.clear();
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
  stopBrowserSpeaking();
}

async function playSpeakBlob(blob: Blob, spoken: string, generation: number, options?: SpeakOptions): Promise<boolean> {
  const timeoutMs = options?.startTimeoutMs;
  const url = URL.createObjectURL(blob);
  return new Promise<boolean>((resolve, reject) => {
    const audio = new Audio(url);
    audio.preload = 'auto';
    currentAudio = audio;
    let frame = 0;
    let startedPlayback = false;
    const startTimer = timeoutMs
      ? window.setTimeout(() => {
          if (!startedPlayback) {
            audio.pause();
            finish(false, new Error(`Voice did not start within ${timeoutMs}ms`));
          }
        }, timeoutMs)
      : 0;
    const tick = () => {
      if (currentAudio !== audio) return;
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const ratio = duration ? audio.currentTime / duration : 0;
      options?.onCaption?.(captionThrough(spoken, ratio));
      frame = window.requestAnimationFrame(tick);
    };
    const finish = (played: boolean, error?: Error) => {
      if (startTimer) window.clearTimeout(startTimer);
      if (frame) window.cancelAnimationFrame(frame);
      options?.onCaption?.(spoken);
      URL.revokeObjectURL(url);
      if (currentAudio === audio) currentAudio = null;
      if (error && options?.throwOnError) reject(error);
      else resolve(played);
    };
    audio.onended = () => finish(startedPlayback);
    audio.onerror = () => finish(false, new Error('Spoken reply failed to play'));
    void audio
      .play()
      .then(() => {
        startedPlayback = true;
        if (startTimer) window.clearTimeout(startTimer);
        options?.onStart?.();
        options?.onCaption?.(captionThrough(spoken, 0));
        frame = window.requestAnimationFrame(tick);
      })
      .catch((error) => finish(false, error instanceof Error ? error : new Error('Spoken reply failed to play')));
  }).then((played) => (generation === speakGeneration ? played : false));
}

export async function speakCloud(text: string, options?: SpeakOptions): Promise<boolean> {
  const spoken = String(text || '').trim();
  if (!spoken) return true;
  const channel = getActiveVoiceChannel();
  if (channel?.connected) {
    voiceDiag('speak_path', { path: 'deepgram_stream_or_line' });
    haltPlayback(false);
    options?.onCaption?.(spoken);
    const started = await channel.speakLine(spoken, {
      agentId: options?.agentId,
      gender: options?.gender,
      language: options?.language,
    });
    if (started) {
      options?.onStart?.();
      return true;
    }
    voiceDiag('speak_path', { path: 'deepgram_stream_or_line_failed', connected: channel.connected });
    return false;
  }
  voiceDiag('speak_path', { path: 'fallback_rest_wav' });
  haltPlayback(false);
  speakAbort = new AbortController();
  const generation = speakGeneration;
  const timeoutMs = options?.startTimeoutMs;
  const fetchTimeoutMs = Math.max(timeoutMs || 0, CLOUD_SPEAK_FETCH_TIMEOUT_MS);
  if (options?.signal) {
    if (options.signal.aborted) return false;
    options.signal.addEventListener('abort', () => speakAbort?.abort(), { once: true });
  }
  const speakOptions = { ...options, signal: options?.signal || speakAbort.signal };
  try {
    options?.onCaption?.(captionThrough(spoken, 0));
    prefetchSpeak(spoken, speakOptions);
    const blob = await Promise.race([
      speakCache.get(speakKey(spoken, speakOptions))!,
      new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error(`Voice did not start within ${fetchTimeoutMs}ms`)), fetchTimeoutMs);
      }),
    ]);
    if (generation !== speakGeneration || options?.signal?.aborted) return false;
    if (!blob) throw new Error(`Voice did not start within ${fetchTimeoutMs}ms`);
    speakCache.delete(speakKey(spoken, speakOptions));
    const started = await playSpeakBlob(blob, spoken, generation, speakOptions);
    speakCache.clear();
    return started;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Could not play the spoken reply';
    if (generation !== speakGeneration || options?.signal?.aborted) return false;
    if (options?.throwOnError) throw new Error(reason);
    options?.onStart?.();
    options?.onCaption?.(spoken);
    await speakBrowser(spoken, options?.gender, options?.language ? speechLanguage(options.language) : undefined);
    return generation === speakGeneration && !options?.signal?.aborted;
  }
}

export function stopCloudSpeaking() {
  haltPlayback(true);
  stopPcmPlayback();
  getActiveVoiceChannel()?.interrupt();
}
