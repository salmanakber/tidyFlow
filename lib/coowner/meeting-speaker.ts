import type { MeetingFloor } from './meeting-floor';

type Output = { close(): void; say(text: string): void };
type VoiceFrame = { audio?: string; turnComplete?: boolean; outputTranscript?: string; voiceFailed?: boolean };
type OpenOutput = (gender: string, push: (frame: VoiceFrame) => void) => Promise<Output>;

// One warm, output-only Gemini channel. A cancelled channel is never relabelled
// with the next turn: callbacks retain the identity of the connection they came from.
export class MeetingSpeaker {
  private channel?: { agentId: number; ready: Promise<Output> };
  private active?: { turnId: number; agentId: number };

  constructor(
    private room: MeetingFloor,
    private open: OpenOutput,
    private send: (frame: Record<string, unknown>) => void,
  ) {}

  prepare(turnId: number, agentId: number) {
    if (!this.room.current(turnId, agentId)) return;
    if (this.channel?.agentId === agentId) return this.channel.ready;
    this.close();
    const channel = {
      agentId,
      ready: this.open(this.room.gender, frame => {
        if (this.channel !== channel) return;
        const active = this.active;
        if (active && this.room.current(active.turnId, agentId)) {
          this.send({ ...frame, ...active, source: 'agent' });
          if (frame.turnComplete) this.active = undefined;
        }
        if (frame.voiceFailed) this.close();
      }),
    };
    this.channel = channel;
    void channel.ready.catch(() => {
      if (this.channel === channel) this.close();
    });
    return channel.ready;
  }

  async speak(turnId: number, agentId: number) {
    const claim = this.room.claimSpeech(turnId, agentId);
    if (!claim) return;
    const ready = this.prepare(turnId, agentId);
    const channel = this.channel;
    const active = { turnId, agentId };
    this.active = active;
    claim.signal.addEventListener('abort', () => {
      // Gemini can finish generating while the browser still has queued PCM.
      if (this.channel === channel) this.close();
      this.send({ source: 'system', turnId, agentId, interrupted: true });
    }, { once: true });
    try {
      const output = await ready;
      if (output && this.active === active && this.room.current(turnId, agentId)) output.say(claim.text);
    } catch {
      if (this.room.current(turnId, agentId)) this.send({ source: 'agent', ...active, voiceFailed: true });
      if (this.active === active) this.close();
    }
  }

  close() {
    const channel = this.channel;
    this.active = undefined;
    this.channel = undefined;
    void channel?.ready.then(output => output.close()).catch(() => undefined);
  }
}
