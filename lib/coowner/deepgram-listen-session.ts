import WebSocket from 'ws';
import { normalizeAgentLanguage } from './languages';
import { createByteCounter, voiceDiag } from './voice-diag';

export const DEEPGRAM_LISTEN_WS = 'wss://api.deepgram.com/v2/listen';

export type ListenSocket = {
  readyState: number;
  send(data: string | Buffer): void;
  close(): void;
  ping?: () => void;
  on(event: 'open' | 'close' | 'error' | 'message', listener: (...args: any[]) => void): void;
};

export type ListenSocketFactory = (url: string, apiKey: string) => ListenSocket;

export type ListenHandlers = {
  onSpeechStart?: () => void;
  onTranscript?: (text: string, final: boolean) => void;
  onEndOfTurn?: (text: string) => void;
  onError?: (reason: string) => void;
};

const OPEN = 1;

export function listenWsUrl(language?: string | null): string {
  const code = normalizeAgentLanguage(language);
  const params = new URLSearchParams({
    model: code === 'en' ? 'flux-general-en' : 'flux-general-multi',
    encoding: 'linear16',
    sample_rate: '16000',
    eot_threshold: '0.55',
    eot_timeout_ms: '800',
  });
  if (code !== 'en') params.append('language_hint', code === 'cn' ? 'zh' : code);
  return `${DEEPGRAM_LISTEN_WS}?${params.toString()}`;
}

function defaultFactory(url: string, apiKey: string): ListenSocket {
  return new WebSocket(url, { headers: { Authorization: `Token ${apiKey}` } }) as unknown as ListenSocket;
}

export class DeepgramListenSession {
  private socket: ListenSocket | null = null;
  private closed = false;
  private heard = '';
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pcm = createByteCounter('deepgram_stt_pcm_sent');
  private reconnecting: Promise<void> | null = null;
  private pending: Buffer[] = [];
  private reconnects = 0;

  constructor(
    private readonly apiKey: string,
    private readonly language: string | null | undefined,
    private readonly handlers: ListenHandlers,
    private readonly factory: ListenSocketFactory = defaultFactory
  ) {}

  async start(): Promise<void> {
    if (this.closed) throw new Error('Listen session closed');
    await new Promise<void>((resolve, reject) => {
      const url = listenWsUrl(this.language);
      voiceDiag('deepgram_listen_connecting', { url, reconnects: this.reconnects });
      const socket = this.factory(url, this.apiKey);
      this.socket = socket;
      let opened = false;
      socket.on('open', () => {
        opened = true;
        voiceDiag('deepgram_listen_open', { url, reconnects: this.reconnects });
        this.armKeepalive();
        this.flushPending();
        resolve();
      });
      socket.on('message', (data: unknown) => this.onMessage(data));
      socket.on('error', (error: Error) => {
        const reason = error instanceof Error ? error.message : 'Deepgram listen failed';
        voiceDiag('deepgram_listen_error', { reason });
        this.handlers.onError?.(reason);
        if (!opened) reject(error instanceof Error ? error : new Error(reason));
      });
      socket.on('close', (code?: number, reason?: Buffer | string) => {
        voiceDiag('deepgram_listen_close', { code: code ?? null, reason: reason ? String(reason) : '', reconnects: this.reconnects });
        this.pcm.flush();
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = null;
        if (this.socket === socket) this.socket = null;
        if (!opened) reject(new Error('Deepgram listen socket closed'));
        else if (!this.closed) void this.reconnect();
      });
      setTimeout(() => {
        if (socket.readyState !== OPEN) reject(new Error('Deepgram listen socket timed out'));
      }, 8000).unref?.();
    });
  }

  sendPcm(pcm: Buffer): void {
    if (this.closed || !pcm.length) {
      this.pcm.drop(pcm.length, this.closed ? 'closed' : 'empty');
      return;
    }
    if (this.socket?.readyState !== OPEN) {
      this.pending.push(Buffer.from(pcm));
      if (this.pending.length > 80) this.pending.shift();
      void this.reconnect();
      return;
    }
    this.pcm.add(pcm.length);
    this.socket.send(pcm);
  }

  private flushPending(): void {
    if (this.socket?.readyState !== OPEN) return;
    const queued = this.pending;
    this.pending = [];
    for (const chunk of queued) {
      this.pcm.add(chunk.length);
      this.socket.send(chunk);
    }
  }

  private reconnect(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.reconnecting) return this.reconnecting;
    if (this.reconnects >= 6) {
      this.pcm.drop(0, 'reconnect limit');
      return Promise.resolve();
    }
    this.reconnects += 1;
    this.reconnecting = this.start()
      .catch((error) => {
        voiceDiag('deepgram_listen_reconnect_failed', {
          reason: error instanceof Error ? error.message : 'Listen reconnect failed',
          reconnects: this.reconnects,
        });
      })
      .finally(() => {
        this.reconnecting = null;
      });
    return this.reconnecting;
  }

  forceEndTurn(): void {
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify({ type: 'ForceEndTurn' }));
  }

  close(): void {
    this.closed = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    try {
      if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify({ type: 'CloseStream' }));
    } catch {
      /* ignore */
    }
    this.socket?.close();
    this.socket = null;
  }

  private armKeepalive(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      try {
        // Flux /v2/listen accepts only CloseStream, ForceEndTurn, and Configure.
        // A KeepAlive text frame closes the socket, so PCM and websocket pings keep it open.
        this.socket?.ping?.();
      } catch {
        /* ignore */
      }
    }, 8000);
    this.pingTimer.unref?.();
  }

  private onMessage(data: unknown): void {
    const text = typeof data === 'string' ? data : Buffer.isBuffer(data) ? data.toString('utf8') : '';
    if (!text) return;
    let payload: { type?: string; event?: string; transcript?: string } = {};
    try {
      payload = JSON.parse(text);
    } catch {
      voiceDiag('deepgram_listen_raw_non_json', { chars: text.length });
      return;
    }
    voiceDiag('deepgram_listen_event', {
      type: payload.type || null,
      event: payload.event || null,
      chars: String(payload.transcript || '').length,
    });
    if (payload.type === 'TurnInfo') {
      const transcript = String(payload.transcript || '').trim();
      if (payload.event === 'StartOfTurn') {
        this.heard = transcript;
        this.handlers.onSpeechStart?.();
        if (transcript) this.handlers.onTranscript?.(transcript, false);
        return;
      }
      if (payload.event === 'Update' || payload.event === 'EagerEndOfTurn') {
        if (transcript) {
          this.heard = transcript;
          this.handlers.onTranscript?.(transcript, false);
        }
        return;
      }
      if (payload.event === 'TurnResumed') {
        if (transcript) this.handlers.onTranscript?.(transcript, false);
        return;
      }
      if (payload.event === 'EndOfTurn') {
        const finalText = transcript || this.heard;
        this.heard = '';
        this.handlers.onTranscript?.(finalText, true);
        this.handlers.onEndOfTurn?.(finalText);
      }
      return;
    }
    if (payload.type === 'Error') {
      const detail = payload as { description?: string; message?: string; code?: string; variant?: string; err_code?: string };
      const reason = String(detail.description || detail.message || detail.err_code || detail.code || 'Listen failed');
      voiceDiag('deepgram_listen_error_event', {
        reason,
        code: detail.code || detail.err_code || null,
        variant: detail.variant || null,
      });
      this.handlers.onError?.(reason);
    }
  }
}
