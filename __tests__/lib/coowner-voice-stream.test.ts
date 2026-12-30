import { DeepgramSpeakSession, speakWsUrl, type SpeakSocket } from '@/lib/coowner/deepgram-speak-session';
import { listenWsUrl } from '@/lib/coowner/deepgram-listen-session';
import { resetSpeakSessionsForTests } from '@/lib/coowner/deepgram-speak-session';
import { startVoiceTurnTiming, logVoiceTurnStep, voiceTurnDurations } from '@/lib/coowner/voice-timing';

class FakeSpeakSocket implements SpeakSocket {
  readyState = 0;
  sent: string[] = [];
  private listeners: Record<string, Array<(...args: any[]) => void>> = {};

  constructor() {
    queueMicrotask(() => {
      this.readyState = 1;
      this.emit('open');
      this.emit('message', JSON.stringify({ type: 'Connected' }), false);
    });
  }

  send(data: string) {
    this.sent.push(data);
    const payload = JSON.parse(data);
    if (payload.type === 'Speak') {
      queueMicrotask(() => {
        this.emit('message', Buffer.from(JSON.stringify({ type: 'SpeechStarted', speech_id: 'dg_sp_test' })), false);
        this.emit('message', Buffer.alloc(8, 1), true);
      });
    }
    if (payload.type === 'Flush') {
      queueMicrotask(() => {
        this.emit('message', Buffer.from(JSON.stringify({ type: 'Flushed' })), false);
        this.emit('message', Buffer.from(JSON.stringify({ type: 'SpeechMetadata', speech_id: 'dg_sp_test' })), false);
      });
    }
    if (payload.type === 'Interrupt') {
      queueMicrotask(() => {
        this.emit('message', JSON.stringify({ type: 'SpeechInterrupted', audio_played_ms: 120 }), false);
      });
    }
  }

  close() {
    this.readyState = 3;
    this.emit('close');
  }

  ping() {}

  on(event: 'open' | 'close' | 'error' | 'message', listener: (...args: any[]) => void) {
    (this.listeners[event] ||= []).push(listener);
  }

  emit(event: string, ...args: any[]) {
    for (const listener of this.listeners[event] || []) listener(...args);
  }
}

describe('streaming voice pipeline', () => {
  afterEach(() => resetSpeakSessionsForTests());

  it('opens Flux TTS without a container and speaks before the full reply is ready', async () => {
    expect(speakWsUrl('flux-sienna-en')).toContain('encoding=linear16');
    expect(speakWsUrl('flux-sienna-en')).toContain('sample_rate=24000');
    expect(speakWsUrl('flux-sienna-en')).not.toContain('container=');
    expect(listenWsUrl('en')).toContain('eot_timeout_ms=800');

    const sockets: FakeSpeakSocket[] = [];
    const session = new DeepgramSpeakSession('dg_test', 'female', 'en', 'test:1', () => {
      const socket = new FakeSpeakSocket();
      sockets.push(socket);
      return socket;
    });
    const chunks: Buffer[] = [];
    const timing = startVoiceTurnTiming('stream-test', 1_000);
    await session.runTurn((active) => {
      active.speak('Two jobs');
      active.speak(' are open.');
    }, {
      onFirstAudio: () => logVoiceTurnStep(timing, 'tts_first_audio', 1_040),
      onAudio: (chunk) => chunks.push(chunk),
    });

    expect(chunks.length).toBeGreaterThan(0);
    expect(sockets[0].sent.some((row) => row.includes('"type":"Speak"'))).toBe(true);
    expect(sockets[0].sent.filter((row) => row.includes('"type":"Flush"'))).toHaveLength(1);
    expect(voiceTurnDurations(timing).firstAudioAfterStopMs).toBe(40);
  });

  it('interrupts an open turn and ignores later audio', async () => {
    const sockets: FakeSpeakSocket[] = [];
    const session = new DeepgramSpeakSession('dg_test', 'male', 'en', 'test:2', () => {
      const socket = new FakeSpeakSocket();
      sockets.push(socket);
      return socket;
    });
    const chunks: Buffer[] = [];
    await session.beginTurn({ onAudio: (chunk) => chunks.push(chunk) });
    session.speak('Hold on.');
    await new Promise((resolve) => setTimeout(resolve, 10));
    const before = chunks.length;
    session.interrupt(80);
    sockets[0].emit('message', Buffer.alloc(8, 2), true);
    expect(sockets[0].sent.some((row) => row.includes('"type":"Interrupt"'))).toBe(true);
    expect(chunks.length).toBe(before);
  });

  it('ends a speak turn that never received text without waiting for Flush', async () => {
    const session = new DeepgramSpeakSession('dg_test', 'female', 'en', 'test:3', () => new FakeSpeakSocket());
    await session.beginTurn();
    session.flush();
    await expect(session.waitForTurn()).resolves.toBeUndefined();
  });

  it('keeps a flushed turn open until Deepgram finishes the audio', async () => {
    const sockets: FakeSpeakSocket[] = [];
    const session = new DeepgramSpeakSession('dg_test', 'female', 'en', 'test:4', () => {
      const socket = new FakeSpeakSocket();
      const original = socket.send.bind(socket);
      socket.send = (data: string) => {
        socket.sent.push(data);
        const payload = JSON.parse(data);
        if (payload.type === 'Speak') {
          queueMicrotask(() => socket.emit('message', Buffer.from(JSON.stringify({ type: 'SpeechStarted' })), false));
        }
        if (payload.type === 'Flush') {
          queueMicrotask(() => {
            socket.emit('message', Buffer.from(JSON.stringify({ type: 'Flushed' })), false);
            socket.emit('message', Buffer.alloc(8, 1), true);
          });
        }
      };
      sockets.push(socket);
      return socket;
    });
    const chunks: Buffer[] = [];
    await session.beginTurn({ onAudio: (chunk) => chunks.push(chunk) });
    session.speak('Hold on.');
    session.flush();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(chunks.length).toBe(1);
    let settled = false;
    void session.waitForTurn().then(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).toBe(false);
    sockets[0].emit('message', Buffer.from(JSON.stringify({ type: 'SpeechMetadata' })), false);
    await session.waitForTurn();
    expect(settled).toBe(true);
  });
});
