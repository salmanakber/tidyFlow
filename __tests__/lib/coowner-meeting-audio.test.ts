jest.mock('@/lib/admin-session', () => ({ getAdminAuthHeaders: () => ({}), getSelectedCompanyId: () => 4 }));

import { MeetingLiveController } from '@/lib/coowner/meeting-live';

const originals = { window: globalThis.window, AudioContext: globalThis.AudioContext, WebSocket: globalThis.WebSocket };
const processor = { connect: jest.fn(), disconnect: jest.fn(), onaudioprocess: null as any };
const sources: Array<{ start: jest.Mock; stop: jest.Mock }> = [];
const frames: any[] = [];
let socket: FakeSocket;

class FakeSocket {
  static OPEN = 1;
  readyState = 1;
  onopen: () => void;
  onmessage: (event: { data: string }) => void;
  constructor() { socket = this; }
  send(data: string) { frames.push(JSON.parse(data)); }
  push(frame: object) { this.onmessage({ data: JSON.stringify(frame) }); }
  close() { this.readyState = 3; }
}

class FakeAudio {
  currentTime = 0;
  sampleRate = 16000;
  createMediaStreamSource() { return { connect: jest.fn(), disconnect: jest.fn() }; }
  createScriptProcessor() { return processor; }
  createAnalyser() { return { connect: jest.fn(), getByteTimeDomainData: jest.fn(), frequencyBinCount: 16 }; }
  createBuffer() { return { duration: 1, getChannelData: () => new Float32Array(32) }; }
  createBufferSource() {
    const source = { connect: jest.fn(), start: jest.fn(), stop: jest.fn() };
    sources.push(source);
    return source;
  }
  async close() {}
}

const mic = (level: number) => processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(512).fill(level) } });
const owner = { source: 'owner', agentId: null, turnId: 0 };
const agent = { source: 'agent', agentId: 9, turnId: 1 };
const pcm = { ...agent, audio: 'AAAAAA==' };

async function setup(kind: 'call' | 'meeting' = 'meeting') {
  const transcript = jest.fn();
  const barge = jest.fn(() => controller.skipTurn());
  const controller = new MeetingLiveController({
    onTranscript: transcript, onInterrupted: barge, onSpeechStart: jest.fn(),
    onReady: jest.fn(), onFailed: jest.fn(),
  });
  const ready = controller.start({ wsUrl: 'ws://localhost/live', stream: {} as MediaStream, kind, agentId: 9 });
  socket.onopen();
  socket.push({ ready: true, turnId: 0 });
  await ready;
  return { controller, transcript, barge };
}

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(globalThis, { window: globalThis, WebSocket: FakeSocket, AudioContext: FakeAudio });
  frames.length = sources.length = 0;
});
afterEach(() => {
  jest.useRealTimers();
  Object.assign(globalThis, originals);
});

test('silent start, interim replacement, speaker filtering and cancellation of pending STT on mute', async () => {
  const { controller, transcript } = await setup();
  expect(frames.map(f => f.type)).toEqual(['start']);
  socket.push({ ...agent, inputTranscript: 'not an owner' });
  socket.push({ ...owner, agentId: 9, inputTranscript: 'wrong source' });
  socket.push({ ...owner, turnId: 99, inputTranscript: 'old transcript' });
  expect(transcript).not.toHaveBeenCalled();
  socket.push({ ...owner, inputTranscript: 'Any', interim: true });
  socket.push({ ...owner, inputTranscript: 'Any jobs?' });
  jest.advanceTimersByTime(400);
  expect(transcript).toHaveBeenLastCalledWith('Any jobs?', true);
  socket.push({ ...owner, inputTranscript: 'Never commit this' });
  controller.setMuted(true);
  jest.advanceTimersByTime(800);
  expect(transcript.mock.calls.filter(([, final]) => final)).toHaveLength(1);
  controller.close();
});

test('PCM plays immediately, mic is held, VAD cuts off scheduled audio and stale frames cannot resume', async () => {
  const { controller, transcript, barge } = await setup();
  controller.hold(1);
  controller.prepareSpeaker(1, 9);
  const playback = controller.speak('Two jobs today.', agent);
  socket.push({ ...pcm, agentId: 8 });
  socket.push({ ...pcm, turnId: 0 });
  socket.push({ ...pcm, source: 'owner' });
  expect(sources).toHaveLength(0);
  socket.push(pcm);
  socket.push(pcm);
  expect(sources[0].start).toHaveBeenCalledTimes(1);
  socket.push({ ...owner, inputTranscript: 'Two jobs today.' });
  mic(0.01);
  mic(0.2); mic(0.2); mic(0.2);
  expect(frames.filter(f => f.audio)).toHaveLength(0);
  mic(0.2);
  expect(barge).toHaveBeenCalledTimes(1);
  expect(frames).toContainEqual({ type: 'interrupt', turnId: 1, agentId: 9, source: 'system' });
  expect(frames.filter(f => f.audio)).toHaveLength(4);
  expect(sources.every(source => source.stop.mock.calls.length === 1)).toBe(true);
  await expect(playback).resolves.toBe(true); // Already audible: never start fallback TTS.
  socket.push(pcm);
  expect(sources).toHaveLength(2);
  socket.push({ ...owner, turnId: 2, inputTranscript: 'Two jobs today.' });
  jest.advanceTimersByTime(450);
  expect(transcript).not.toHaveBeenCalled();
  socket.push({ ...owner, turnId: 2, inputTranscript: 'Who is free?' });
  jest.advanceTimersByTime(450);
  expect(transcript).toHaveBeenLastCalledWith('Who is free?', true);
  controller.close();
});

test('single-call playback still accepts tagged speech with the microphone muted', async () => {
  const { controller } = await setup('call');
  controller.setMuted(true);
  const playback = controller.speak('Welcome.');
  expect(frames).toContainEqual({ ...agent, text: 'SAY: Welcome.' });
  socket.push(pcm);
  socket.push({ ...agent, turnComplete: true });
  jest.advanceTimersByTime(1200);
  await expect(playback).resolves.toBe(true);
  controller.close();
});
