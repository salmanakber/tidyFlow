import { getAdminAuthHeaders, getSelectedCompanyId } from '@/lib/admin-session';
import { liveRelayUrl } from './meeting-live';
import { playPcmChunk, stopPcmPlayback, waitForPcmPlayback } from './pcm-player';
import { isIgnorableSpeech } from './speech-filter';
import { logVoiceTurnStep, startVoiceTurnTiming, type VoiceTurnTiming } from './voice-timing';

type VoiceHandlers = {
  onSpeechStart?: () => void;
  onTranscript?: (text: string, final: boolean) => void;
  onEndOfTurn?: (text: string) => void;
  onError?: (reason: string) => void;
};

let channel: VoiceChannel | null = null;

export class VoiceChannel {
  private socket: WebSocket | null = null;
  private ready = false;
  private speakWait: ((ok: boolean) => void) | null = null;
  private speakStartWait: ((ok: boolean) => void) | null = null;
  private turnWait: ((text: string) => void) | null = null;
  private firstAudio = false;
  timing: VoiceTurnTiming | null = null;

  constructor(public handlers: VoiceHandlers = {}) {}

  get connected() {
    return this.ready && this.socket?.readyState === WebSocket.OPEN;
  }

  async start(input: { agentId?: number | null; gender?: string | null; language?: string | null }): Promise<boolean> {
    const headers = getAdminAuthHeaders();
    const token = String(headers.Authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return false;
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(liveRelayUrl('/api/coowner/voice'));
      socket.binaryType = 'arraybuffer';
      this.socket = socket;
      const timer = window.setTimeout(() => reject(new Error('Voice channel timed out')), 8000);
      socket.onopen = () => {
        socket.send(JSON.stringify({
          type: 'start',
          token,
          companyId: getSelectedCompanyId() || undefined,
          agentId: input.agentId || undefined,
          gender: input.gender || undefined,
          language: input.language || undefined,
        }));
      };
      socket.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Voice channel failed'));
      };
      socket.onmessage = (event) => {
        if (typeof event.data !== 'string') {
          if (!this.firstAudio) {
            this.firstAudio = true;
            if (this.timing) logVoiceTurnStep(this.timing, 'tts_first_audio');
            if (this.timing) logVoiceTurnStep(this.timing, 'playback_start');
          }
          void playPcmChunk(event.data as ArrayBuffer);
          return;
        }
        const message = JSON.parse(event.data) as { type?: string; text?: string; final?: boolean; message?: string };
        if (message.type === 'ready') {
          window.clearTimeout(timer);
          this.ready = true;
          resolve();
          return;
        }
        if (message.type === 'speech_start') this.handlers.onSpeechStart?.();
        if (message.type === 'transcript') this.handlers.onTranscript?.(String(message.text || ''), Boolean(message.final));
        if (message.type === 'end_of_turn') {
          const text = String(message.text || '').trim();
          this.handlers.onEndOfTurn?.(text);
          this.turnWait?.(isIgnorableSpeech(text) ? '' : text);
          this.turnWait = null;
        }
        if (message.type === 'speak_started') this.speakStartWait?.(true);
        if (message.type === 'speak_done') this.speakWait?.(true);
        if (message.type === 'interrupted') this.speakWait?.(false);
        if (message.type === 'error') {
          this.handlers.onError?.(String(message.message || 'Voice failed'));
          this.speakWait?.(false);
        }
      };
      socket.onclose = () => {
        this.ready = false;
      };
    }).catch(() => false);
    return this.connected;
  }

  sendPcm(pcm: ArrayBuffer | Uint8Array) {
    if (!this.connected) return;
    this.socket?.send(pcm);
  }

  setVoice(input: { agentId?: number | null; gender?: string | null; language?: string | null }) {
    this.socket?.send(JSON.stringify({ type: 'set_voice', ...input }));
  }

  markUserStopped(turnId: string) {
    this.timing = startVoiceTurnTiming(turnId);
  }

  async speakLine(text: string, input?: { agentId?: number | null; gender?: string | null; language?: string | null }): Promise<boolean> {
    if (!this.connected || !text.trim()) return false;
    this.firstAudio = false;
    stopPcmPlayback();
    const done = new Promise<boolean>((resolve) => {
      this.speakWait = resolve;
    });
    this.socket?.send(JSON.stringify({ type: 'speak_line', text, ...input }));
    const ok = await done;
    this.speakWait = null;
    if (ok) await waitForPcmPlayback();
    return ok;
  }

  async beginSpeak(input?: { agentId?: number | null; gender?: string | null; language?: string | null; turnId?: string }) {
    if (!this.connected) return false;
    this.firstAudio = false;
    stopPcmPlayback();
    const started = new Promise<boolean>((resolve) => {
      this.speakStartWait = resolve;
      window.setTimeout(() => resolve(false), 4000);
    });
    this.socket?.send(JSON.stringify({ type: 'speak_begin', ...input }));
    const ok = await started;
    this.speakStartWait = null;
    return ok;
  }

  pushText(text: string) {
    if (!this.connected || !text) return;
    this.socket?.send(JSON.stringify({ type: 'speak', text }));
  }

  async finishSpeak(): Promise<boolean> {
    if (!this.connected) return false;
    const done = new Promise<boolean>((resolve) => {
      this.speakWait = resolve;
    });
    this.socket?.send(JSON.stringify({ type: 'flush' }));
    const ok = await done;
    this.speakWait = null;
    if (ok) await waitForPcmPlayback();
    return ok;
  }

  waitForSpeech(signal?: AbortSignal): Promise<string> {
    return new Promise((resolve) => {
      this.turnWait = resolve;
      signal?.addEventListener('abort', () => {
        this.turnWait = null;
        resolve('');
      }, { once: true });
    });
  }

  interrupt() {
    stopPcmPlayback();
    this.socket?.send(JSON.stringify({ type: 'interrupt' }));
    this.speakWait?.(false);
    this.speakWait = null;
  }

  close() {
    this.interrupt();
    this.socket?.close();
    this.socket = null;
    this.ready = false;
  }
}

export function getActiveVoiceChannel() {
  return channel;
}

export function setActiveVoiceChannel(next: VoiceChannel | null) {
  channel = next;
}

export async function listenOnVoiceChannel(options?: {
  signal?: AbortSignal;
}): Promise<string> {
  const active = channel;
  if (!active?.connected) throw new Error('Voice channel unavailable');
  return active.waitForSpeech(options?.signal);
}
