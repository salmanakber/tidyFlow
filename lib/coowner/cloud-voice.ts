import { getCoownerAuthHeaders } from '@/lib/coowner/client';
import {
  createSpeechRecognition,
  speakText as speakBrowser,
  speechSupported,
  stopSpeaking as stopBrowserSpeaking,
} from '@/lib/coowner/browser-voice';

let currentAudio: HTMLAudioElement | null = null;
let currentUtteranceStop: (() => void) | null = null;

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

async function transcribeBlob(blob: Blob): Promise<string> {
  const body = new FormData();
  body.append('audio', blob, blob.type.includes('mp4') ? 'speech.mp4' : 'speech.webm');
  const res = await fetch('/api/coowner/voice/transcribe', {
    method: 'POST',
    headers: getCoownerAuthHeaders(),
    body,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || 'Could not transcribe that recording');
  }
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

export async function captureSpeech(options?: {
  maxMs?: number;
  silenceMs?: number;
  onLevel?: (level: number) => void;
}): Promise<string> {
  if (!microphoneSupported()) {
    throw new Error('This browser cannot record from the microphone.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = pickMimeType();
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];
  const audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(stream);
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const samples = new Uint8Array(new ArrayBuffer(analyser.fftSize));
  const maxMs = options?.maxMs ?? 12000;
  const silenceMs = options?.silenceMs ?? 1100;
  let heardSpeech = false;
  let silentFor = 0;
  let lastTick = Date.now();
  let stopped = false;
  let timer = 0;

  const cleanup = () => {
    if (timer) window.clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    void audioContext.close().catch(() => undefined);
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

  recorder.start(200);
  const startedAt = Date.now();
  timer = window.setInterval(() => {
    const now = Date.now();
    const delta = now - lastTick;
    lastTick = now;
    const level = rmsLevel(analyser, samples);
    options?.onLevel?.(level);
    if (level > 0.035) {
      heardSpeech = true;
      silentFor = 0;
    } else if (heardSpeech) {
      silentFor += delta;
    }
    if ((heardSpeech && silentFor >= silenceMs) || now - startedAt >= maxMs) {
      stop();
    }
  }, 120);

  currentUtteranceStop = stop;

  try {
    const blob = await finished;
    currentUtteranceStop = null;
    if (!blob.size) return '';
    return await transcribeBlob(blob);
  } catch (error) {
    cleanup();
    currentUtteranceStop = null;
    throw error;
  }
}

function listenWithBrowser(): Promise<string> {
  return new Promise((resolve, reject) => {
    const rec = createSpeechRecognition();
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

export async function listenForSpeech(options?: {
  maxMs?: number;
  silenceMs?: number;
  onLevel?: (level: number) => void;
}): Promise<string> {
  if (microphoneSupported()) {
    try {
      const text = await captureSpeech(options);
      if (text) return text;
    } catch (error) {
      if (!speechSupported()) throw error;
    }
  }
  if (speechSupported()) return listenWithBrowser();
  throw new Error('Voice needs a microphone in this browser.');
}

export function stopVoiceCapture() {
  currentUtteranceStop?.();
  currentUtteranceStop = null;
}

export async function speakCloud(text: string): Promise<void> {
  const spoken = String(text || '').trim();
  if (!spoken) return;
  stopCloudSpeaking();
  try {
    const res = await fetch('/api/coowner/voice/speak', {
      method: 'POST',
      headers: { ...getCoownerAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: spoken }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.message || 'Could not play the spoken reply');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    await new Promise<void>((resolve) => {
      const audio = new Audio(url);
      currentAudio = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        currentAudio = null;
        resolve();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        currentAudio = null;
        resolve();
      };
      void audio.play().catch(() => resolve());
    });
  } catch {
    await speakBrowser(spoken);
  }
}

export function stopCloudSpeaking() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
  stopBrowserSpeaking();
}
