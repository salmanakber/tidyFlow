'use client';

import { DEFAULT_VOICE_START_TIMEOUT_MS, lateAudioBelongsToSkippedTurn } from './voice-timeout';

export type LiveLatencySample = {
  textSentAt: number;
  firstAudioAt: number | null;
  playbackStartedAt: number | null;
};

export type LiveTokenUsage = {
  inputTokens: number;
  outputTokens: number;
};

type LiveHandlers = {
  onTranscript: (text: string, final: boolean) => void;
  onSpeechStart: () => void;
  onInterrupted: () => void;
  onReady: () => void;
  onFailed: (reason: string) => void;
  onDisconnected?: (reason: string) => void;
  onRateLimit?: (reason: string) => void;
  onLatency?: (sample: LiveLatencySample) => void;
  onCaptionProgress?: (visible: string) => void;
  onLevel?: (level: number) => void;
  onAudioStart?: (turnId: number) => void;
  onVoiceError?: (reason: string) => void;
};

function downsample(buffer: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return buffer;
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.round(buffer.length / ratio));
  const next = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    next[i] = buffer[Math.min(buffer.length - 1, Math.floor(i * ratio))] || 0;
  }
  return next;
}

function floatTo16Bit(buffer: Float32Array): ArrayBuffer {
  const out = new Int16Array(buffer.length);
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, buffer[i] || 0));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out.buffer;
}

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function isRateLimit(message: unknown): boolean {
  const text = JSON.stringify(message || {}).toLowerCase();
  return /resource_exhausted|rate.?limit|429|quota/.test(text);
}

function readUsage(message: any): LiveTokenUsage | null {
  const usage = message?.usageMetadata || message?.usage || message?.serverContent?.usageMetadata;
  if (!usage) return null;
  const inputTokens = Number(usage.promptTokenCount || usage.inputTokenCount || usage.inputTokens || 0);
  const outputTokens = Number(usage.candidatesTokenCount || usage.responseTokenCount || usage.outputTokenCount || usage.outputTokens || 0);
  if (!inputTokens && !outputTokens) return null;
  return { inputTokens: Math.max(0, Math.round(inputTokens)), outputTokens: Math.max(0, Math.round(outputTokens)) };
}

export class MeetingLiveController {
  private socket: WebSocket | null = null;
  private audioContext: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private playContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private playTime = 0;
  private muted = false;
  private closed = false;
  private heard = '';
  private silenceTimer = 0;
  private expectingSpeech = false;
  private ready = false;
  private speakDone: ((played: boolean) => void) | null = null;
  private heardAudio = false;
  private resumeHandle = '';
  private stream: MediaStream | null = null;
  private model = '';
  private reconnecting = false;
  private vocabulary: string[] = [];
  private spokenLine = '';
  private playbackStartedAt = 0;
  private playbackDuration = 0;
  private captionTimer = 0;
  private latency: LiveLatencySample | null = null;
  private levelTimer = 0;
  private voiceHint = '';
  private speakTurnId = 0;
  private activeTurnId = 0;
  private startTimeoutMs = DEFAULT_VOICE_START_TIMEOUT_MS;
  private lastAudioAt = 0;
  private stallTimer = 0;
  private usage: LiveTokenUsage = { inputTokens: 0, outputTokens: 0 };

  constructor(private handlers: LiveHandlers) {}

  getUsage(): LiveTokenUsage {
    return { ...this.usage };
  }

  async start(input: { wsUrl: string; model: string; stream: MediaStream; vocabulary?: string[]; voiceHint?: string; startTimeoutMs?: number }) {
    this.closed = false;
    this.stream = input.stream;
    this.model = input.model;
    this.vocabulary = input.vocabulary || [];
    this.voiceHint = input.voiceHint || '';
    if (input.startTimeoutMs) this.startTimeoutMs = input.startTimeoutMs;
    await this.openSocket(input.wsUrl, input.model);
    if (!this.audioContext) await this.startMic(input.stream);
  }

  async reconnect(input: { wsUrl: string; model: string; vocabulary?: string[]; voiceHint?: string }) {
    if (this.closed) return;
    this.reconnecting = true;
    this.ready = false;
    if (input.vocabulary) this.vocabulary = input.vocabulary;
    if (input.voiceHint) this.voiceHint = input.voiceHint;
    if (this.socket && this.socket.readyState === WebSocket.OPEN) this.socket.close(1000, 'Reconnecting');
    this.socket = null;
    try {
      await this.openSocket(input.wsUrl, input.model || this.model);
    } finally {
      this.reconnecting = false;
    }
  }

  private async openSocket(wsUrl: string, model: string) {
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(wsUrl);
      this.socket = socket;
      const timer = window.setTimeout(() => reject(new Error('Gemini Live did not start')), 8000);
      socket.onopen = () => {
        socket.send(
          JSON.stringify({
            setup: {
              model: `models/${model}`,
              generationConfig: { responseModalities: ['AUDIO'] },
              inputAudioTranscription: this.vocabulary.length ? { customVocabulary: this.vocabulary } : {},
              outputAudioTranscription: {},
              sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {},
              systemInstruction: {
                parts: [
                  {
                    text: `You are the meeting voice channel for TidyFlow. Do not answer business questions and do not invent company facts. Stay silent unless a message begins with SAY:. When a message begins with SAY:, speak only the text after SAY:, clearly and briefly. If the owner starts talking, stop immediately. ${this.voiceHint}`.trim(),
                  },
                ],
              },
            },
          })
        );
      };
      socket.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Gemini Live connection failed'));
      };
      socket.onclose = () => {
        if (this.closed || this.reconnecting) return;
        if (!this.ready) {
          window.clearTimeout(timer);
          reject(new Error('Gemini Live closed before it was ready'));
          return;
        }
        this.ready = false;
        this.handlers.onDisconnected?.('Gemini Live disconnected');
      };
      socket.onmessage = async (event) => {
        const raw = typeof event.data === 'string' ? event.data : await event.data.text();
        const message = JSON.parse(raw);
        const usage = readUsage(message);
        if (usage) {
          this.usage = {
            inputTokens: Math.max(this.usage.inputTokens, usage.inputTokens),
            outputTokens: Math.max(this.usage.outputTokens, usage.outputTokens),
          };
        }
        if (isRateLimit(message)) {
          this.handlers.onRateLimit?.('The voice service is busy. Please wait a moment and try again.');
          return;
        }
        if (message.setupComplete) {
          window.clearTimeout(timer);
          this.ready = true;
          this.handlers.onReady();
          resolve();
          return;
        }
        if (message.sessionResumptionUpdate?.newHandle) {
          this.resumeHandle = String(message.sessionResumptionUpdate.newHandle);
        }
        if (message.goAway) {
          this.handlers.onDisconnected?.('Gemini Live session is ending');
          return;
        }
        if (message.error) {
          const reason = String(message.error?.message || 'Gemini Live failed');
          if (isRateLimit(message.error)) this.handlers.onRateLimit?.(reason);
          else {
            this.handlers.onVoiceError?.(reason);
            this.handlers.onFailed(reason);
          }
          return;
        }
        this.onServerMessage(message);
      };
    });
  }

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  skipTurn(turnId?: number) {
    if (turnId && turnId !== this.activeTurnId) return;
    this.activeTurnId = this.speakTurnId + 1;
    this.expectingSpeech = false;
    this.speakDone?.(false);
    this.stopPlayback();
  }

  speak(text: string, options?: { timeoutMs?: number; turnId?: number }): Promise<boolean> {
    const line = text.trim();
    if (!line || !this.socket || this.socket.readyState !== WebSocket.OPEN) return Promise.resolve(false);
    this.speakDone?.(this.heardAudio);
    this.speakTurnId += 1;
    this.activeTurnId = options?.turnId || this.speakTurnId;
    const turnId = this.activeTurnId;
    this.expectingSpeech = true;
    this.heardAudio = false;
    this.spokenLine = line;
    this.playbackStartedAt = 0;
    this.playbackDuration = 0;
    this.lastAudioAt = 0;
    this.latency = { textSentAt: Date.now(), firstAudioAt: null, playbackStartedAt: null };
    const timeoutMs = options?.timeoutMs || this.startTimeoutMs;
    this.socket.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: `SAY: ${line}` }] }],
          turnComplete: true,
        },
      })
    );
    return new Promise((resolve) => {
      const finish = (played: boolean) => {
        this.speakDone = null;
        this.expectingSpeech = false;
        this.stopCaptionClock();
        this.clearStallTimer();
        if (this.latency) this.handlers.onLatency?.(this.latency);
        resolve(played && !lateAudioBelongsToSkippedTurn(turnId, this.activeTurnId));
      };
      const startTimer = window.setTimeout(() => {
        if (lateAudioBelongsToSkippedTurn(turnId, this.activeTurnId)) {
          finish(false);
          return;
        }
        if (!this.heardAudio) {
          this.handlers.onVoiceError?.(`Voice did not start within ${timeoutMs}ms`);
          this.activeTurnId = turnId + 1;
          this.stopPlayback();
          finish(false);
        }
      }, timeoutMs);
      this.speakDone = (played) => {
        window.clearTimeout(startTimer);
        const waitMs = this.playContext
          ? Math.max(0, (this.playTime - this.playContext.currentTime) * 1000)
          : 0;
        window.setTimeout(() => finish(played), waitMs + 40);
      };
    });
  }

  stopPlayback() {
    this.expectingSpeech = false;
    this.speakDone?.(this.heardAudio);
    this.playTime = 0;
    this.stopCaptionClock();
    this.clearStallTimer();
    if (this.playContext && this.playContext.state !== 'closed') {
      void this.playContext.close().catch(() => undefined);
    }
    this.playContext = null;
    this.analyser = null;
  }

  close() {
    this.closed = true;
    this.ready = false;
    this.activeTurnId += 1;
    this.stopPlayback();
    if (this.silenceTimer) window.clearTimeout(this.silenceTimer);
    if (this.levelTimer) window.clearInterval(this.levelTimer);
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
    } catch {
      /* already disconnected */
    }
    this.processor = null;
    this.source = null;
    if (this.audioContext && this.audioContext.state !== 'closed') {
      void this.audioContext.close().catch(() => undefined);
    }
    this.audioContext = null;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      this.socket.close(1000, 'Meeting ended');
    }
    this.socket = null;
  }

  private async startMic(stream: MediaStream) {
    const context = new AudioContext();
    this.audioContext = context;
    if (context.state === 'suspended') await context.resume().catch(() => undefined);
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => {
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
      const input = event.inputBuffer.getChannelData(0);
      const pcm = this.muted ? new Float32Array(input.length) : downsample(input, context.sampleRate, 16000);
      this.socket.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              data: bytesToBase64(floatTo16Bit(pcm)),
              mimeType: 'audio/pcm;rate=16000',
            },
          },
        })
      );
    };
    source.connect(processor);
    processor.connect(context.destination);
    this.source = source;
    this.processor = processor;
  }

  private onServerMessage(message: any) {
    const content = message?.serverContent;
    if (!content) return;
    if (content.interrupted) {
      this.heard = '';
      this.stopPlayback();
      this.handlers.onInterrupted();
    }
    const incoming = String(content.inputTranscription?.text || content.interimInputTranscription?.text || '').trim();
    if (incoming) {
      if (this.expectingSpeech && !content.interrupted) {
        this.handlers.onSpeechStart();
        this.stopPlayback();
        this.handlers.onInterrupted();
      }
      this.heard = `${this.heard} ${incoming}`.trim();
      this.handlers.onSpeechStart();
      this.handlers.onTranscript(this.heard, false);
      if (this.silenceTimer) window.clearTimeout(this.silenceTimer);
      this.silenceTimer = window.setTimeout(() => {
        const text = this.heard.trim();
        this.heard = '';
        if (text) this.handlers.onTranscript(text, true);
      }, 900);
    }
    if (!this.expectingSpeech) return;
    const parts = content.modelTurn?.parts || [];
    for (const part of parts) {
      const data = part?.inlineData?.data;
      if (data) {
        if (lateAudioBelongsToSkippedTurn(this.speakTurnId, this.activeTurnId) || !this.expectingSpeech) {
          continue;
        }
        const first = !this.heardAudio;
        this.heardAudio = true;
        this.lastAudioAt = Date.now();
        if (this.latency && !this.latency.firstAudioAt) this.latency.firstAudioAt = Date.now();
        this.playPcm(String(data));
        if (first) this.handlers.onAudioStart?.(this.activeTurnId);
        this.armStallTimer();
      }
    }
    if (content.turnComplete) {
      this.expectingSpeech = false;
      this.speakDone?.(this.heardAudio);
    }
  }

  private armStallTimer() {
    this.clearStallTimer();
    this.stallTimer = window.setTimeout(() => {
      if (!this.expectingSpeech || !this.heardAudio) return;
      if (Date.now() - this.lastAudioAt < 2400) return;
      this.handlers.onVoiceError?.('Voice playback stalled');
      this.activeTurnId = this.speakTurnId + 1;
      this.stopPlayback();
      this.speakDone?.(false);
    }, 2500);
  }

  private clearStallTimer() {
    if (this.stallTimer) window.clearTimeout(this.stallTimer);
    this.stallTimer = 0;
  }

  private playPcm(base64: string) {
    if (!this.expectingSpeech) return;
    const bytes = base64ToBytes(base64);
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    if (!this.playContext || this.playContext.state === 'closed') {
      this.playContext = new AudioContext({ sampleRate: 24000 });
      this.playTime = this.playContext.currentTime;
      this.analyser = this.playContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.connect(this.playContext.destination);
      this.startLevelMeter();
    }
    const context = this.playContext;
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
    const buffer = context.createBuffer(1, samples.length, 24000);
    const channel = buffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const value = samples[i] / 32768;
      channel[i] = value;
      peak = Math.max(peak, Math.abs(value));
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser || context.destination);
    const startAt = Math.max(context.currentTime, this.playTime);
    source.start(startAt);
    this.playTime = startAt + buffer.duration;
    this.playbackDuration += buffer.duration;
    if (!this.playbackStartedAt) {
      this.playbackStartedAt = Date.now();
      if (this.latency) this.latency.playbackStartedAt = this.playbackStartedAt;
      this.startCaptionClock();
    }
    this.handlers.onLevel?.(peak);
  }

  private startCaptionClock() {
    this.stopCaptionClock();
    const tick = () => {
      if (!this.playbackStartedAt || !this.spokenLine) return;
      const elapsed = (Date.now() - this.playbackStartedAt) / 1000;
      const ratio = this.playbackDuration > 0 ? Math.min(1, elapsed / Math.max(this.playbackDuration, 0.4)) : 0;
      const chars = Math.max(1, Math.round(this.spokenLine.length * Math.max(ratio, 0.08)));
      this.handlers.onCaptionProgress?.(this.spokenLine.slice(0, chars));
    };
    tick();
    this.captionTimer = window.setInterval(tick, 80);
  }

  private stopCaptionClock() {
    if (this.captionTimer) window.clearInterval(this.captionTimer);
    this.captionTimer = 0;
  }

  private startLevelMeter() {
    if (this.levelTimer) window.clearInterval(this.levelTimer);
    this.levelTimer = window.setInterval(() => {
      if (!this.analyser) return;
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) {
        const value = (data[i] - 128) / 128;
        sum += value * value;
      }
      this.handlers.onLevel?.(Math.sqrt(sum / data.length));
    }, 80);
  }
}
