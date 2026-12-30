import WebSocket from 'ws';
import { deepgramFallbackModel, deepgramModelForAgent } from './deepgram-voice';
import type { AgentGender } from './gender';
import { voiceDiag } from './voice-diag';

export const DEEPGRAM_SPEAK_WS = 'wss://api.deepgram.com/v2/speak';
export const SPEAK_SAMPLE_RATE = 24000;
export const SPEAK_ENCODING = 'linear16';

export type SpeakSocket = {
  readyState: number;
  send(data: string): void;
  close(): void;
  ping?: () => void;
  on(event: 'open' | 'close' | 'error' | 'message', listener: (...args: any[]) => void): void;
};

export type SpeakSocketFactory = (url: string, apiKey: string) => SpeakSocket;

export type SpeakTurnHandlers = {
  onAudio?: (chunk: Buffer) => void;
  onFirstAudio?: () => void;
};

type PendingTurn = {
  flushed: boolean;
  interrupted: boolean;
  firstAudio: boolean;
  spoken: boolean;
  handlers: SpeakTurnHandlers;
  resolve: () => void;
  reject: (error: Error) => void;
};

const OPEN = 1;
const sessions = new Map<string, DeepgramSpeakSession>();

export function speakSessionKey(input: { companyId: number; agentId: number; gender: AgentGender; language?: string | null }): string {
  return `${input.companyId}:${input.agentId}:${deepgramModelForAgent(input.gender, input.language)}`;
}

function defaultFactory(url: string, apiKey: string): SpeakSocket {
  return new WebSocket(url, { headers: { Authorization: `Token ${apiKey}` } }) as unknown as SpeakSocket;
}

export function speakWsUrl(model: string): string {
  const params = new URLSearchParams({
    model,
    encoding: SPEAK_ENCODING,
    sample_rate: String(SPEAK_SAMPLE_RATE),
  });
  return `${DEEPGRAM_SPEAK_WS}?${params.toString()}`;
}

export class DeepgramSpeakSession {
  readonly key: string;
  private socket: SpeakSocket | null = null;
  private connecting: Promise<void> | null = null;
  private turn: PendingTurn | null = null;
  private turnDone: Promise<void> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnects = 0;
  private model: string;
  private readonly fallbackModel: string;

  constructor(
    private readonly apiKey: string,
    gender: AgentGender,
    language: string | null | undefined,
    key: string,
    private readonly factory: SpeakSocketFactory = defaultFactory
  ) {
    this.key = key;
    this.model = deepgramModelForAgent(gender, language);
    this.fallbackModel = deepgramFallbackModel(gender);
  }

  get busy(): boolean {
    return Boolean(this.turn);
  }

  async ensureOpen(): Promise<void> {
    if (this.closed) throw new Error('Speak session closed');
    if (this.socket?.readyState === OPEN) return;
    if (this.connecting) return this.connecting;
    this.connecting = this.connect(this.model).catch(async (error) => {
      if (this.model !== this.fallbackModel) {
        this.model = this.fallbackModel;
        return this.connect(this.model);
      }
      throw error;
    }).finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  speak(text: string): void {
    const spoken = String(text || '');
    if (!spoken || !this.turn || this.turn.flushed || this.turn.interrupted) return;
    this.turn.spoken = true;
    voiceDiag('deepgram_speak_sent', { at: Date.now(), chars: spoken.length, model: this.model });
    this.sendJson({ type: 'Speak', text: spoken });
  }

  flush(): void {
    if (!this.turn || this.turn.flushed || this.turn.interrupted) return;
    this.turn.flushed = true;
    if (!this.turn.spoken) {
      const turn = this.turn;
      this.turn = null;
      turn.resolve();
      return;
    }
    this.sendJson({ type: 'Flush' });
  }

  interrupt(playbackOffsetMs?: number): void {
    if (!this.turn) {
      this.sendJson({ type: 'Interrupt' });
      return;
    }
    this.turn.interrupted = true;
    const payload: Record<string, unknown> = { type: 'Interrupt' };
    if (playbackOffsetMs != null && Number.isFinite(playbackOffsetMs)) {
      payload.playback_offset = { type: 'time_ms', value: Math.max(0, Math.round(playbackOffsetMs)) };
    }
    this.sendJson(payload);
    const turn = this.turn;
    this.turn = null;
    turn.resolve();
  }

  async runTurn(write: (session: DeepgramSpeakSession) => Promise<void> | void, handlers: SpeakTurnHandlers = {}): Promise<void> {
    const run = this.queue.then(() => this.startTurn(write, handlers));
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async beginTurn(handlers: SpeakTurnHandlers = {}): Promise<void> {
    const run = this.queue.then(() => this.openTurn(handlers));
    this.queue = run.then(() => this.waitForTurn()).then(() => undefined, () => undefined);
    return run;
  }

  waitForTurn(): Promise<void> {
    return this.turnDone || Promise.resolve();
  }

  close(): void {
    this.closed = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    try {
      this.sendJson({ type: 'Close' });
    } catch {
      /* already closed */
    }
    this.socket?.close();
    this.socket = null;
    if (this.turn) {
      this.turn.reject(new Error('Speak session closed'));
      this.turn = null;
    }
    sessions.delete(this.key);
  }

  private async startTurn(write: (session: DeepgramSpeakSession) => Promise<void> | void, handlers: SpeakTurnHandlers): Promise<void> {
    await this.openTurn(handlers);
    const done = this.waitForTurn();
    try {
      await write(this);
      this.flush();
      await done;
    } catch (error) {
      this.turn = null;
      throw error instanceof Error ? error : new Error('Speak turn failed');
    }
  }

  private async openTurn(handlers: SpeakTurnHandlers): Promise<void> {
    await this.ensureOpen();
    this.turnDone = new Promise<void>((resolve, reject) => {
      this.turn = {
        flushed: false,
        interrupted: false,
        firstAudio: false,
        spoken: false,
        handlers,
        resolve: () => {
          this.turnDone = null;
          resolve();
        },
        reject: (error) => {
          this.turnDone = null;
          reject(error);
        },
      };
    });
  }

  private connect(model: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = speakWsUrl(model);
      voiceDiag('deepgram_speak_connecting', { model, encoding: SPEAK_ENCODING, sampleRate: SPEAK_SAMPLE_RATE });
      const socket = this.factory(url, this.apiKey);
      this.socket = socket;
      const fail = (error: Error) => {
        if (this.socket === socket) this.socket = null;
        reject(error);
      };
      socket.on('open', () => {
        this.reconnects = 0;
        this.armKeepalive();
        voiceDiag('deepgram_speak_open', { model });
        resolve();
      });
      socket.on('message', (data: unknown, isBinary?: boolean) => {
        this.onMessage(data, isBinary);
      });
      socket.on('error', (error: Error) => {
        const reason = error instanceof Error ? error.message : 'Deepgram speak socket error';
        voiceDiag('deepgram_speak_error', { model, reason });
        fail(error instanceof Error ? error : new Error(reason));
      });
      socket.on('close', (code?: number, reason?: Buffer | string) => {
        voiceDiag('deepgram_speak_close', { model, code: code ?? null, reason: reason ? String(reason) : '' });
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = null;
        if (this.socket === socket) this.socket = null;
        if (this.turn && !this.turn.interrupted) {
          const turn = this.turn;
          this.turn = null;
          turn.reject(new Error('Deepgram speak socket closed'));
        }
        if (!this.closed && this.reconnects < 3) {
          this.reconnects += 1;
          void this.ensureOpen().catch(() => undefined);
        }
      });
      setTimeout(() => {
        if (socket.readyState !== OPEN) fail(new Error('Deepgram speak socket timed out'));
      }, 8000).unref?.();
    });
  }

  private onMessage(data: unknown, isBinary?: boolean): void {
    const asBuffer = Buffer.isBuffer(data)
      ? data
      : data instanceof ArrayBuffer
        ? Buffer.from(data)
        : ArrayBuffer.isView(data)
          ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
          : null;
    const looksLikeJson = Boolean(asBuffer && asBuffer.length && asBuffer[0] === 0x7b);
    if ((Boolean(isBinary) || (asBuffer && typeof data !== 'string')) && asBuffer && !looksLikeJson) {
      const chunk = asBuffer;
      if (!this.turn || this.turn.interrupted || !chunk.length) return;
      if (!this.turn.firstAudio) {
        this.turn.firstAudio = true;
        this.turn.handlers.onFirstAudio?.();
      }
      this.turn.handlers.onAudio?.(chunk);
      return;
    }
    const text = typeof data === 'string' ? data : asBuffer ? asBuffer.toString('utf8') : String(data || '');
    let payload: { type?: string; description?: string } = {};
    try {
      payload = JSON.parse(text);
    } catch {
      return;
    }
    voiceDiag('deepgram_speak_event', { type: payload.type || null, description: payload.description || null, model: this.model });
    if (payload.type === 'Connected' || payload.type === 'SpeechStarted') return;
    if (payload.type === 'Flushed') {
      const turn = this.turn;
      setTimeout(() => {
        if (this.turn === turn && turn && !turn.interrupted) {
          this.turn = null;
          turn.resolve();
        }
      }, 250).unref?.();
      return;
    }
    if (payload.type === 'SpeechMetadata' || payload.type === 'SpeechInterrupted') {
      const turn = this.turn;
      this.turn = null;
      turn?.resolve();
      return;
    }
    if (payload.type === 'Error') {
      const turn = this.turn;
      this.turn = null;
      turn?.reject(new Error(payload.description || 'Deepgram speech failed'));
    }
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (this.socket?.readyState !== OPEN) return;
    this.socket.send(JSON.stringify(payload));
  }

  private armKeepalive(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      try {
        this.socket?.ping?.();
      } catch {
        /* ignore */
      }
    }, 20_000);
    this.pingTimer.unref?.();
  }
}

export function getSpeakSession(input: {
  companyId: number;
  agentId: number;
  apiKey: string;
  gender: AgentGender;
  language?: string | null;
  factory?: SpeakSocketFactory;
}): DeepgramSpeakSession {
  const key = speakSessionKey(input);
  const existing = sessions.get(key);
  if (existing) return existing;
  const session = new DeepgramSpeakSession(input.apiKey, input.gender, input.language, key, input.factory);
  sessions.set(key, session);
  return session;
}

export function closeSpeakSession(key: string): void {
  sessions.get(key)?.close();
}

export function closeCompanySpeakSessions(companyId: number): void {
  for (const [key, session] of sessions) {
    if (key.startsWith(`${companyId}:`)) session.close();
  }
}

export function resetSpeakSessionsForTests(): void {
  for (const session of sessions.values()) session.close();
  sessions.clear();
}

