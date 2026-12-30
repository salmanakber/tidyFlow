import { getAdminAuthHeaders, getSelectedCompanyId } from '@/lib/admin-session';
import { liveRelayUrl } from './meeting-live';
import { enqueuePcmChunk, stopPcmPlayback, waitForPcmPlayback } from './pcm-player';
import { isIgnorableSpeech } from './speech-filter';
import { logVoiceTurnStep, startVoiceTurnTiming, type VoiceTurnTiming } from './voice-timing';
import { createByteCounter, voiceDiag } from './voice-diag';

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
  private spokeText = false;
  private pcmOut = createByteCounter('browser_pcm_sent');
  timing: VoiceTurnTiming | null = null;
  lastStartFailure = '';

  constructor(public handlers: VoiceHandlers = {}) {}

  get connected() {
    return this.ready && this.socket?.readyState === WebSocket.OPEN;
  }

  async start(input: { agentId?: number | null; gender?: string | null; language?: string | null }): Promise<boolean> {
    const headers = getAdminAuthHeaders();
    const token = String(headers.Authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) {
      this.lastStartFailure = 'missing auth token';
      voiceDiag('browser_ws_start_failed', { reason: this.lastStartFailure });
      return false;
    }
    const url = liveRelayUrl('/api/coowner/voice');
    voiceDiag('browser_ws_connecting', {
      url,
      protocol: typeof window !== 'undefined' ? window.location.protocol : '',
      secure: typeof window !== 'undefined' ? window.isSecureContext : null,
    });
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
      this.socket = socket;
      const timer = window.setTimeout(() => reject(new Error('Voice channel timed out')), 20000);
      socket.onopen = () => {
        voiceDiag('browser_ws_open', { url, note: 'HTTP 101 implied by browser open' });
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
          const bytes = (event.data as ArrayBuffer).byteLength || 0;
          voiceDiag('browser_tts_audio', { bytes });
          if (!this.firstAudio) {
            this.firstAudio = true;
            voiceDiag('tts_first_audio', { at: Date.now() });
            if (this.timing) logVoiceTurnStep(this.timing, 'tts_first_audio');
            if (this.timing) logVoiceTurnStep(this.timing, 'playback_start');
            voiceDiag('playback_start', { at: Date.now() });
          }
          void enqueuePcmChunk(event.data as ArrayBuffer);
          return;
        }
        const message = JSON.parse(event.data) as { type?: string; text?: string; final?: boolean; message?: string };
        if (message.type === 'ready') {
          window.clearTimeout(timer);
          this.ready = true;
          voiceDiag('browser_ws_ready', { sampleRateHint: 24000 });
          resolve();
          return;
        }
        if (message.type === 'speech_start') {
          voiceDiag('stt_speech_start', {});
          this.handlers.onSpeechStart?.();
        }
        if (message.type === 'transcript') {
          voiceDiag('stt_transcript', { chars: String(message.text || '').length, final: Boolean(message.final) });
          this.handlers.onTranscript?.(String(message.text || ''), Boolean(message.final));
        }
        if (message.type === 'end_of_turn') {
          const text = String(message.text || '').trim();
          const ignored = isIgnorableSpeech(text);
          voiceDiag('stt_end_of_turn', { chars: text.length, ignoredBySpeechFilter: ignored });
          this.handlers.onEndOfTurn?.(text);
          this.turnWait?.(ignored ? '' : text);
          this.turnWait = null;
        }
        if (message.type === 'speak_started') this.speakStartWait?.(true);
        if (message.type === 'speak_done') this.speakWait?.(true);
        if (message.type === 'interrupted') {
          this.speakStartWait?.(false);
          this.speakWait?.(false);
        }
        if (message.type === 'error') {
          voiceDiag('browser_ws_error_message', { message: String(message.message || 'Voice failed') });
          this.handlers.onError?.(String(message.message || 'Voice failed'));
          this.speakStartWait?.(false);
          this.speakWait?.(false);
        }
      };
      socket.onclose = (event) => {
        voiceDiag('browser_ws_close', { code: event.code, reason: event.reason || '', wasReady: this.ready });
        this.ready = false;
        this.speakStartWait?.(false);
        this.speakWait?.(false);
      };
    }).catch((error) => {
      this.lastStartFailure = error instanceof Error ? error.message : 'Voice channel failed';
      voiceDiag('browser_ws_start_failed', { reason: this.lastStartFailure });
      return false;
    });
    if (!this.connected && !this.lastStartFailure) this.lastStartFailure = 'socket not ready';
    return this.connected;
  }

  private sendJson(payload: Record<string, unknown>) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(payload));
    return true;
  }

  sendPcm(pcm: ArrayBuffer | Uint8Array) {
    const bytes = pcm instanceof Uint8Array ? pcm.byteLength : pcm.byteLength;
    if (!this.connected) {
      this.pcmOut.drop(bytes, 'channel not connected');
      return;
    }
    this.pcmOut.add(bytes);
    this.socket?.send(pcm);
  }

  setVoice(input: { agentId?: number | null; gender?: string | null; language?: string | null }) {
    this.sendJson({ type: 'set_voice', ...input });
  }

  markUserStopped(turnId: string) {
    this.timing = startVoiceTurnTiming(turnId);
  }

  async speakLine(text: string, input?: { agentId?: number | null; gender?: string | null; language?: string | null }): Promise<boolean> {
    if (!this.connected || !text.trim()) return false;
    this.firstAudio = false;
    this.spokeText = true;
    stopPcmPlayback();
    const done = new Promise<boolean>((resolve) => {
      this.speakWait = resolve;
      window.setTimeout(() => resolve(false), 15000);
    });
    this.sendJson({ type: 'speak_line', text, ...input });
    const ok = await done;
    this.speakWait = null;
    if (ok) await waitForPcmPlayback();
    return ok && this.firstAudio;
  }

  async beginSpeak(input?: { agentId?: number | null; gender?: string | null; language?: string | null; turnId?: string }) {
    if (!this.connected) return false;
    this.firstAudio = false;
    this.spokeText = false;
    stopPcmPlayback();
    const started = new Promise<boolean>((resolve) => {
      this.speakStartWait = resolve;
      window.setTimeout(() => resolve(false), 10000);
    });
    voiceDiag('speak_begin_sent', { at: Date.now(), turnId: input?.turnId || null });
    this.sendJson({ type: 'speak_begin', ...input });
    const ok = await started;
    this.speakStartWait = null;
    if (!ok) voiceDiag('speak_begin_failed', { turnId: input?.turnId || null, connected: this.connected });
    return ok;
  }

  pushText(text: string) {
    if (!this.connected || !text) return;
    this.spokeText = true;
    voiceDiag('speak_text_sent', { at: Date.now(), chars: text.length });
    if (this.timing) logVoiceTurnStep(this.timing, 'speak_sent');
    this.sendJson({ type: 'speak', text });
  }

  get streamedText() {
    return this.spokeText;
  }

  async finishSpeak(): Promise<boolean> {
    if (!this.connected) return false;
    const done = new Promise<boolean>((resolve) => {
      this.speakWait = resolve;
      window.setTimeout(() => resolve(false), 15000);
    });
    voiceDiag('speak_flush_sent', { at: Date.now(), spokeText: this.spokeText });
    this.sendJson({ type: 'flush' });
    const ok = await done;
    this.speakWait = null;
    if (ok && this.firstAudio) await waitForPcmPlayback();
    return ok && this.firstAudio;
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
    this.sendJson({ type: 'interrupt' });
    this.speakStartWait?.(false);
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
