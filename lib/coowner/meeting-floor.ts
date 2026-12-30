import type { CoownerActor } from './types';

// The custom Node server loads the WS relay and Next routes from separate bundles.
// Keep their floor in the same process, scoped to the verified host and workspace.
export class MeetingFloor {
  activeSpeakerId: number | null = null;
  floorLock: number | null = null;
  turnId = 0;
  readonly interruptedTurnIds = new Set<number>();
  private controller: AbortController | null = null;
  private recent = new Set<string>();
  private cutOff = false;
  private expiry?: ReturnType<typeof setTimeout>;
  private playbackTimer?: ReturnType<typeof setTimeout>;
  private spoken = false;
  private reply = '';
  gender = 'female';

  touch(onExpire: () => void) {
    clearTimeout(this.expiry);
    this.expiry = setTimeout(() => {
      this.interrupt(this.turnId);
      onExpire();
    }, 30 * 60_000);
    this.expiry.unref?.();
  }

  begin(messageId: string, interrupted = false) {
    if (messageId && this.recent.has(messageId)) return null;
    if (messageId) {
      this.recent.add(messageId);
      if (this.recent.size > 64) this.recent.delete(this.recent.values().next().value);
    }
    this.interrupt(this.turnId);
    const cutOff = interrupted || this.cutOff;
    this.cutOff = false;
    this.controller = new AbortController();
    this.spoken = false;
    this.reply = '';
    return { turnId: ++this.turnId, signal: this.controller.signal, cutOff };
  }

  select(turnId: number, agentId: number, gender: string) {
    if (!this.current(turnId) || this.activeSpeakerId !== null) return false;
    this.activeSpeakerId = this.floorLock = agentId;
    this.gender = gender;
    this.spoken = false;
    this.reply = '';
    return true;
  }

  releaseSpeaker(turnId: number) {
    if (!this.current(turnId)) return false;
    this.activeSpeakerId = null;
    this.spoken = false;
    this.reply = '';
    return true;
  }

  current(turnId: number, agentId?: number) {
    return !!this.controller && turnId === this.turnId && !this.interruptedTurnIds.has(turnId)
      && (agentId === undefined || agentId === this.activeSpeakerId);
  }

  // Only a finalized, server-generated answer can be voiced, once.
  authorizeSpeech(turnId: number, agentId: number, text: string) {
    if (!this.current(turnId, agentId)) return;
    this.reply = text;
    this.playbackTimer = setTimeout(() => this.interrupt(turnId), 90_000);
    this.playbackTimer.unref?.();
  }

  claimSpeech(turnId: number, agentId: number) {
    if (!this.current(turnId, agentId) || !this.reply || this.spoken) return null;
    this.spoken = true;
    return { text: this.reply, signal: this.controller!.signal };
  }

  finish(turnId: number) {
    if (!this.current(turnId)) return;
    clearTimeout(this.playbackTimer);
    this.activeSpeakerId = null;
    this.controller = null;
    this.reply = '';
  }

  interrupt(turnId: number) {
    if (!this.current(turnId)) return;
    const controller = this.controller;
    this.finish(turnId);
    this.interruptedTurnIds.add(turnId);
    if (this.interruptedTurnIds.size > 32) this.interruptedTurnIds.delete(this.interruptedTurnIds.values().next().value);
    this.cutOff = true;
    this.turnId++;
    controller?.abort();
  }
}

const shared = globalThis as typeof globalThis & { meetingFloors?: Map<string, MeetingFloor> };
const rooms = shared.meetingFloors ??= new Map<string, MeetingFloor>();

export function meetingFloor(actor: Pick<CoownerActor, 'companyId' | 'userId'>, meetingId: number) {
  const key = `${actor.companyId}:${actor.userId}:${meetingId}`;
  let roomState = rooms.get(key);
  if (!roomState) {
    roomState = new MeetingFloor();
    rooms.set(key, roomState);
  }
  roomState.touch(() => rooms.delete(key));
  return roomState;
}
