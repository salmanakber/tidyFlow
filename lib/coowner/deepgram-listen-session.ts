import WebSocket from 'ws';
import { normalizeAgentLanguage } from './languages';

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

  constructor(
    private readonly apiKey: string,
    private readonly language: string | null | undefined,
    private readonly handlers: ListenHandlers,
    private readonly factory: ListenSocketFactory = defaultFactory
  ) {}

  async start(): Promise<void> {
    if (this.closed) throw new Error('Listen session closed');
    await new Promise<void>((resolve, reject) => {
      const socket = this.factory(listenWsUrl(this.language), this.apiKey);
      this.socket = socket;
      socket.on('open', () => resolve());
      socket.on('message', (data: unknown) => this.onMessage(data));
      socket.on('error', (error: Error) => {
        const reason = error instanceof Error ? error.message : 'Deepgram listen failed';
        this.handlers.onError?.(reason);
        reject(error instanceof Error ? error : new Error(reason));
      });
      socket.on('close', () => {
        this.socket = null;
      });
      setTimeout(() => {
        if (socket.readyState !== OPEN) reject(new Error('Deepgram listen socket timed out'));
      }, 8000).unref?.();
    });
  }

  sendPcm(pcm: Buffer): void {
    if (this.closed || this.socket?.readyState !== OPEN || !pcm.length) return;
    this.socket.send(pcm);
  }

  forceEndTurn(): void {
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify({ type: 'ForceEndTurn' }));
  }

  close(): void {
    this.closed = true;
    try {
      if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify({ type: 'CloseStream' }));
    } catch {
      /* ignore */
    }
    this.socket?.close();
    this.socket = null;
  }

  private onMessage(data: unknown): void {
    const text = typeof data === 'string' ? data : Buffer.isBuffer(data) ? data.toString('utf8') : '';
    if (!text) return;
    let payload: { type?: string; event?: string; transcript?: string } = {};
    try {
      payload = JSON.parse(text);
    } catch {
      return;
    }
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
    if (payload.type === 'Error') this.handlers.onError?.(String((payload as { description?: string }).description || 'Listen failed'));
  }
}
