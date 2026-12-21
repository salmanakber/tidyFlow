'use client';

type LiveHandlers = {
  onTranscript: (text: string, final: boolean) => void;
  onSpeechStart: () => void;
  onInterrupted: () => void;
  onReady: () => void;
  onFailed: (reason: string) => void;
  onDisconnected?: (reason: string) => void;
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

export class MeetingLiveController {
  private socket: WebSocket | null = null;
  private audioContext: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private playContext: AudioContext | null = null;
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

  constructor(private handlers: LiveHandlers) {}

  async start(input: { wsUrl: string; model: string; stream: MediaStream }) {
    this.closed = false;
    this.stream = input.stream;
    this.model = input.model;
    await this.openSocket(input.wsUrl, input.model);
    if (!this.audioContext) await this.startMic(input.stream);
  }

  async reconnect(input: { wsUrl: string; model: string }) {
    if (this.closed) return;
    this.reconnecting = true;
    this.ready = false;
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
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {},
              systemInstruction: {
                parts: [
                  {
                    text: 'You are the meeting voice channel for TidyFlow. Do not answer business questions and do not invent company facts. Stay silent unless a message begins with SAY:. When a message begins with SAY:, speak only the text after SAY:, clearly and briefly. If the owner starts talking, stop immediately.',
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
        this.onServerMessage(message);
      };
    });
  }

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  speak(text: string): Promise<boolean> {
    const line = text.trim();
    if (!line || !this.socket || this.socket.readyState !== WebSocket.OPEN) return Promise.resolve(false);
    this.speakDone?.(this.heardAudio);
    this.expectingSpeech = true;
    this.heardAudio = false;
    this.playTime = 0;
    if (this.playContext && this.playContext.state !== 'closed') {
      void this.playContext.close().catch(() => undefined);
    }
    this.playContext = null;
    this.socket.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: `SAY: ${line}` }] }],
          turnComplete: true,
        },
      })
    );
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.speakDone = null;
        this.expectingSpeech = false;
        resolve(this.heardAudio);
      }, Math.min(16000, Math.max(2200, line.length * 60)));
      this.speakDone = (played) => {
        window.clearTimeout(timer);
        this.speakDone = null;
        resolve(played);
      };
    });
  }

  stopPlayback() {
    this.expectingSpeech = false;
    this.speakDone?.(this.heardAudio);
    this.playTime = 0;
    if (this.playContext && this.playContext.state !== 'closed') {
      void this.playContext.close().catch(() => undefined);
    }
    this.playContext = null;
  }

  close() {
    this.closed = true;
    this.ready = false;
    this.stopPlayback();
    if (this.silenceTimer) window.clearTimeout(this.silenceTimer);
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
    if (this.socket && this.socket.readyState === WebSocket.OPEN) this.socket.close(1000, 'Meeting ended');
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
      this.stopPlayback();
      this.handlers.onInterrupted();
    }
    const incoming = String(content.inputTranscription?.text || '').trim();
    if (incoming) {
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
        this.heardAudio = true;
        this.playPcm(String(data));
      }
    }
    if (content.turnComplete) {
      this.expectingSpeech = false;
      this.speakDone?.(this.heardAudio);
    }
  }

  private playPcm(base64: string) {
    const bytes = base64ToBytes(base64);
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    if (!this.playContext || this.playContext.state === 'closed') {
      this.playContext = new AudioContext({ sampleRate: 24000 });
      this.playTime = this.playContext.currentTime;
    }
    const context = this.playContext;
    const buffer = context.createBuffer(1, samples.length, 24000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) channel[i] = samples[i] / 32768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const startAt = Math.max(context.currentTime, this.playTime);
    source.start(startAt);
    this.playTime = startAt + buffer.duration;
  }
}
