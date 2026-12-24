'use client';

import { getAdminAuthHeaders, getSelectedCompanyId } from '@/lib/admin-session';
import { DEFAULT_VOICE_START_TIMEOUT_MS } from './voice-timeout';
import { applyLiveTranscript, emptyLiveTranscript, visibleLiveTranscript } from './live-transcript';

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

export type MeetingLiveStartInput = {
  wsUrl?: string;
  model?: string;
  stream: MediaStream;
  vocabulary?: string[];
  voiceHint?: string;
  startTimeoutMs?: number;
  kind?: 'meeting' | 'call';
  meetingId?: number | null;
  sessionId?: number | null;
  agentId?: number | null;
  gender?: string | null;
};

function floatTo16BitBase64(buffer: Float32Array): string {
  const pcm = new Int16Array(buffer.length);
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, buffer[i] || 0));
    pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64PcmToFloat32(value: string): Float32Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) out[i] = pcm[i] / 32768;
  return out;
}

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

function isRateLimit(message: unknown): boolean {
  if (!message || typeof message !== 'object') return false;
  const row = message as { error?: unknown; code?: unknown };
  const text = `${typeof row.error === 'string' ? row.error : JSON.stringify(row.error || {})} ${String(row.code || '')}`.toLowerCase();
  return /resource_exhausted|rate.?limit|\b429\b|quota exceeded/.test(text);
}

export function liveRelayUrl(path = '/api/coowner/live'): string {
  if (typeof window === 'undefined') return path;
  if (/^wss?:\/\//i.test(path)) return path;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${proto}//${window.location.host}${suffix}`;
}

function liveAuthPayload() {
  const headers = getAdminAuthHeaders();
  const token = String(headers.Authorization || '').replace(/^Bearer\s+/i, '');
  return {
    token,
    companyId: getSelectedCompanyId() || undefined,
  };
}

export class MeetingLiveController {
  private socket: WebSocket | null = null;
  private audioContext: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private playContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private playTime = 0;
  private scheduledSources: AudioBufferSourceNode[] = [];
  private muted = false;
  private closed = false;
  private heard = emptyLiveTranscript();
  private micTurn = 0;
  private speakerId: number | null = null;
  private held = false;
  private echoUntil = 0;
  private noiseFloor = 0.008;
  private playbackLevel = 0;
  private preRoll: Float32Array[] = [];
  private silenceTimer = 0;
  private expectingSpeech = false;
  private ready = false;
  private speakDone: ((played: boolean) => void) | null = null;
  private heardAudio = false;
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
  private startInput: MeetingLiveStartInput | null = null;

  constructor(private handlers: LiveHandlers) {}

  getUsage(): LiveTokenUsage {
    return { ...this.usage };
  }

  async start(input: MeetingLiveStartInput) {
    this.closed = false;
    this.stream = input.stream;
    this.model = input.model || '';
    this.vocabulary = input.vocabulary || [];
    this.voiceHint = input.voiceHint || '';
    this.startInput = input;
    if (input.startTimeoutMs) this.startTimeoutMs = input.startTimeoutMs;
    await this.openSocket(input);
    if (this.closed) return;
    if (!this.audioContext) await this.startMic(input.stream);
  }

  async reconnect(input: { wsUrl?: string; model?: string; vocabulary?: string[]; voiceHint?: string }) {
    if (this.closed || !this.startInput) return;
    this.reconnecting = true;
    this.ready = false;
    if (input.vocabulary) this.vocabulary = input.vocabulary;
    if (input.voiceHint) this.voiceHint = input.voiceHint;
    if (this.socket && this.socket.readyState === WebSocket.OPEN) this.socket.close(1000, 'Reconnecting');
    this.socket = null;
    try {
      await this.openSocket({
        ...this.startInput,
        wsUrl: input.wsUrl || this.startInput.wsUrl,
        model: input.model || this.model,
        vocabulary: this.vocabulary,
        voiceHint: this.voiceHint,
      });
    } finally {
      this.reconnecting = false;
    }
  }

  private async openSocket(input: MeetingLiveStartInput) {
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(liveRelayUrl(input.wsUrl || '/api/coowner/live'));
      this.socket = socket;
      const timer = window.setTimeout(() => reject(new Error('Gemini Live did not start')), 12000);
      socket.onopen = () => {
        const auth = liveAuthPayload();
        socket.send(
          JSON.stringify({
            type: 'start',
            token: auth.token,
            companyId: auth.companyId,
            kind: input.kind || 'meeting',
            meetingId: input.meetingId || undefined,
            sessionId: input.sessionId || undefined,
            agentId: input.agentId || undefined,
            gender: input.gender || undefined,
            voiceHint: this.voiceHint || input.voiceHint || '',
            vocabulary: this.vocabulary,
          })
        );
      };
      socket.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Gemini Live connection failed'));
      };
      socket.onclose = () => {
        if (this.closed || this.reconnecting || this.socket !== socket) return;
        if (!this.ready) {
          window.clearTimeout(timer);
          reject(new Error('Gemini Live closed before it was ready'));
          return;
        }
        this.ready = false;
        this.handlers.onDisconnected?.('Gemini Live disconnected');
      };
      socket.onmessage = (event) => {
        if (this.closed || this.socket !== socket) return;
        const message = JSON.parse(String(event.data || '{}'));
        if (message.usage) {
          this.usage = {
            inputTokens: Math.max(this.usage.inputTokens, Number(message.usage.inputTokens || 0)),
            outputTokens: Math.max(this.usage.outputTokens, Number(message.usage.outputTokens || 0)),
          };
        }
        if (isRateLimit(message)) {
          const reason = 'The voice service is busy. Please wait a moment and try again.';
          this.handlers.onRateLimit?.(reason);
          if (!this.ready) {
            window.clearTimeout(timer);
            reject(new Error(reason));
          }
          return;
        }
        if (message.ready) {
          window.clearTimeout(timer);
          this.micTurn = Number(message.turnId || 0);
          this.ready = true;
          if (message.model) this.model = String(message.model);
          this.handlers.onReady();
          resolve();
          return;
        }
        if (message.error) {
          const reason = String(message.error || 'Gemini Live failed');
          this.handlers.onVoiceError?.(reason);
          if (!this.ready) {
            window.clearTimeout(timer);
            reject(new Error(reason));
            return;
          }
          this.handlers.onFailed(reason);
          return;
        }
        this.onRelayMessage(message);
      };
    });
  }

  setMuted(muted: boolean) {
    if (muted && !this.muted) this.micTurn++;
    this.muted = muted;
    if (muted) this.clearInput();
  }

  private control(type: string) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type, source: 'system', turnId: this.activeTurnId, agentId: this.speakerId }));
    }
  }

  private clearInput() {
    window.clearTimeout(this.silenceTimer);
    this.heard = emptyLiveTranscript();
    this.preRoll = [];
    this.control('hold');
  }

  hold(turnId = 0) {
    this.held = true;
    this.activeTurnId = turnId;
    this.speakerId = null;
    this.clearInput();
  }

  prepareSpeaker(turnId: number, agentId: number) {
    if (this.activeTurnId !== turnId) return;
    this.speakerId = agentId;
    this.control('prepare');
  }

  release() {
    this.control('played');
    this.held = false;
    this.preRoll = [];
    this.micTurn = Math.max(this.micTurn + 1, this.activeTurnId + 1);
    this.echoUntil = Date.now() + 1200;
    this.activeTurnId = 0;
    this.speakerId = null;
  }

  skipTurn(turnId?: number) {
    if (turnId && turnId !== this.activeTurnId) return;
    if (this.held) this.control('interrupt');
    this.stopPlayback();
    this.held = false;
    this.preRoll = [];
    this.micTurn = Math.max(this.micTurn + 1, this.activeTurnId + 1);
    this.echoUntil = Date.now() + 1400;
    this.activeTurnId = 0;
    this.speakerId = null;
  }

  speak(text: string, options?: { timeoutMs?: number; turnId?: number; agentId?: number }): Promise<boolean> {
    const line = text.trim();
    if (!line || !this.ready || this.socket?.readyState !== WebSocket.OPEN) return Promise.resolve(false);
    if (this.speakDone) this.stopPlayback();
    this.speakTurnId += 1;
    this.activeTurnId = options?.turnId || this.speakTurnId;
    this.speakerId = options?.agentId ?? this.startInput?.agentId ?? null;
    const turnId = this.activeTurnId;
    this.expectingSpeech = true;
    this.heardAudio = false;
    this.spokenLine = line;
    this.playbackStartedAt = 0;
    this.playbackDuration = 0;
    this.lastAudioAt = 0;
    this.latency = { textSentAt: Date.now(), firstAudioAt: null, playbackStartedAt: null };
    const timeoutMs = options?.timeoutMs || this.startTimeoutMs;
    if (this.startInput?.kind === 'call') {
      this.socket.send(JSON.stringify({ source: 'agent', agentId: this.speakerId, turnId, text: `SAY: ${line}` }));
    } else {
      this.control('speak');
    }
    return new Promise((resolve) => {
      let drainTimer = 0;
      const finish = (played: boolean) => {
        window.clearTimeout(startTimer);
        window.clearTimeout(drainTimer);
        this.speakDone = null;
        this.expectingSpeech = false;
        this.echoUntil = Date.now() + 1200;
        this.stopCaptionClock();
        this.clearStallTimer();
        if (this.latency) this.handlers.onLatency?.(this.latency);
        // Playback that already started must never be replayed through fallback.
        resolve(played || this.heardAudio);
      };
      const startTimer = window.setTimeout(() => {
        if (!this.heardAudio) {
          this.handlers.onVoiceError?.(`Voice did not start within ${timeoutMs}ms`);
          this.control('skip_voice');
          this.stopPlayback();
        }
      }, timeoutMs);
      this.speakDone = (played) => {
        window.clearTimeout(startTimer);
        if (!played || this.closed) {
          finish(false);
          return;
        }
        const waitMs = this.playContext
          ? Math.max(0, (this.playTime - this.playContext.currentTime) * 1000)
          : 0;
        drainTimer = window.setTimeout(() => finish(played), waitMs + 40);
      };
    });
  }

  stopPlayback() {
    this.expectingSpeech = false;
    this.speakDone?.(false);
    this.playTime = 0;
    this.stopCaptionClock();
    this.clearStallTimer();
    for (const source of this.scheduledSources) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    }
    this.scheduledSources = [];
    this.playbackLevel = 0;
    if (this.levelTimer) window.clearInterval(this.levelTimer);
    this.handlers.onLevel?.(0);
    if (this.playContext && this.playContext.state !== 'closed') {
      void this.playContext.close().catch(() => undefined);
    }
    this.playContext = null;
    this.analyser = null;
  }

  private isEchoOfSpokenLine(transcript: string) {
    const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const heard = normalize(transcript);
    const spoken = normalize(this.spokenLine);
    if (!heard || !spoken) return false;
    if (spoken === heard || (heard.length >= 6 && spoken.includes(heard))) return true;
    const heardWords = heard.split(' ').filter((word) => word.length > 2);
    if (heardWords.length < 3) return false;
    const spokenWords = new Set(spoken.split(' '));
    const overlap = heardWords.filter((word) => spokenWords.has(word)).length;
    return overlap / heardWords.length >= 0.7;
  }

  close() {
    if (this.held) this.control('interrupt');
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
    const context = new AudioContext({ sampleRate: 16000 });
    this.audioContext = context;
    if (context.state === 'suspended') await context.resume().catch(() => undefined);
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(512, 1, 1);
    processor.onaudioprocess = (event) => {
      if (this.closed || this.muted || !this.ready) return;
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
      const input = event.inputBuffer.getChannelData(0);
      const pcm = downsample(input, context.sampleRate, 16000);
      let energy = 0;
      for (const sample of pcm) energy += sample * sample;
      const rms = Math.sqrt(energy / pcm.length);
      if (this.held) {
        // Only local, echo-cancelled mic samples reach this detector. Keep a
        // short onset buffer so a real interruption doesn't lose the first word.
        const threshold = Math.max(this.speakDone ? 0.055 : 0.032, this.noiseFloor * 4, this.playbackLevel * 0.55);
        if (rms < threshold) {
          this.preRoll = [];
          return;
        }
        this.preRoll.push(pcm.slice());
        if (this.preRoll.length < 4) return;
        const onset = this.preRoll;
        this.preRoll = [];
        this.handlers.onInterrupted();
        if (!this.held && !this.muted) for (const frame of onset) this.sendMic(frame);
        return;
      }
      if (this.speakDone) return;
      if (rms < 0.04) this.noiseFloor = this.noiseFloor * 0.96 + rms * 0.04;
      this.sendMic(pcm);
    };
    source.connect(processor);
    processor.connect(context.destination);
    this.source = source;
    this.processor = processor;
  }

  private sendMic(pcm: Float32Array) {
    if (this.socket?.readyState !== WebSocket.OPEN || this.socket.bufferedAmount > 32000) return;
    this.socket.send(JSON.stringify({
      source: 'owner', agentId: null, turnId: this.micTurn, audio: floatTo16BitBase64(pcm),
    }));
  }

  private onRelayMessage(message: any) {
    if (this.closed) return;
    if (message.source === 'system' && message.interrupted && this.held && message.turnId === this.activeTurnId) {
      this.handlers.onInterrupted();
      return;
    }
    const incoming = String(message.inputTranscript || '').trim();
    if (incoming) {
      if (this.muted || this.held || this.speakDone || message.source !== 'owner' ||
          message.agentId !== null || message.turnId !== this.micTurn) return;
      const first = !visibleLiveTranscript(this.heard);
      this.heard = applyLiveTranscript(this.heard, incoming, !!message.interim);
      const preview = visibleLiveTranscript(this.heard);
      const echo = Date.now() < this.echoUntil && this.isEchoOfSpokenLine(preview);
      if (!echo && first) this.handlers.onSpeechStart();
      if (!echo) this.handlers.onTranscript(preview, false);
      if (this.silenceTimer) window.clearTimeout(this.silenceTimer);
      this.silenceTimer = window.setTimeout(() => {
        this.heard = emptyLiveTranscript();
        if (!echo && !this.held && !this.muted && !this.closed) this.handlers.onTranscript(preview, true);
      }, /[.!?。！？؟]$/.test(preview) ? 380 : 640);
      return;
    }
    if (!this.expectingSpeech || message.source !== 'agent' ||
        message.turnId !== this.activeTurnId || message.agentId !== this.speakerId) return;
    if (message.voiceFailed) {
      this.stopPlayback();
      return;
    }
    if (message.audio) {
      const first = !this.heardAudio;
      this.heardAudio = true;
      this.lastAudioAt = Date.now();
      if (this.latency && !this.latency.firstAudioAt) this.latency.firstAudioAt = Date.now();
      this.playPcm(String(message.audio));
      if (first) this.handlers.onAudioStart?.(this.activeTurnId);
      this.armStallTimer();
    }
    if (message.turnComplete) {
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
      this.control('skip_voice');
      this.stopPlayback();
    }, 2500);
  }

  private clearStallTimer() {
    if (this.stallTimer) window.clearTimeout(this.stallTimer);
    this.stallTimer = 0;
  }

  private playPcm(base64: string) {
    if (this.closed || !this.expectingSpeech) return;
    const samples = base64PcmToFloat32(base64);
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
    buffer.getChannelData(0).set(samples);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser || context.destination);
    const startAt = Math.max(context.currentTime + 0.02, this.playTime);
    source.start(startAt);
    this.playTime = startAt + buffer.duration;
    this.playbackDuration += buffer.duration;
    this.scheduledSources.push(source);
    source.onended = () => {
      this.scheduledSources = this.scheduledSources.filter((item) => item !== source);
    };
    let peak = 0;
    for (let i = 0; i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i] || 0));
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
      this.playbackLevel = Math.sqrt(sum / data.length);
      this.handlers.onLevel?.(this.playbackLevel);
    }, 80);
  }
}
