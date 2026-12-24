import { MeetingFloor, meetingFloor } from '@/lib/coowner/meeting-floor';
import { MeetingSpeaker } from '@/lib/coowner/meeting-speaker';
import { meetingRead, meetingReply, meetingToolData } from '@/lib/coowner/meeting-limits';

test('a room admits one speaker, scopes by host and tenant and never replays a duplicate', () => {
  const room = meetingFloor({ companyId: 4, userId: 5 }, 6);
  expect(meetingFloor({ companyId: 4, userId: 5 }, 6)).toBe(room);
  expect(meetingFloor({ companyId: 3, userId: 5 }, 6)).not.toBe(room);
  expect(meetingFloor({ companyId: 4, userId: 7 }, 6)).not.toBe(room);
  const first = room.begin('first');
  expect(room.select(first.turnId, 3, 'male')).toBe(true);
  expect(room.select(first.turnId, 4, 'male')).toBe(false);
  expect(room.current(first.turnId, 4)).toBe(false);
  expect(room.begin('first')).toBeNull();
  const next = room.begin('second');
  expect(first.signal.aborted).toBe(true);
  expect(room.interruptedTurnIds.has(first.turnId)).toBe(true);
  expect(next.cutOff).toBe(true);
  room.finish(first.turnId);
  expect(room.current(next.turnId)).toBe(true);
  expect(room.floorLock).toBe(3);
  room.finish(next.turnId);
  expect(room.begin('third').cutOff).toBe(false);
});

test('silent join; warm voice streams before completion, abort closes it and drops late PCM', async () => {
  const room = new MeetingFloor();
  const send = jest.fn();
  const connections: Array<{ push: (frame: any) => void; say: jest.Mock; close: jest.Mock }> = [];
  const speaker = new MeetingSpeaker(room, async (_, push) => {
    const channel = { push, say: jest.fn(), close: jest.fn() };
    connections.push(channel);
    return channel;
  }, send);
  expect(connections).toHaveLength(0);
  const first = room.begin('one');
  room.select(first.turnId, 7, 'female');
  await speaker.prepare(first.turnId, 7);
  const original = connections[0];
  original.push({ audio: 'unsolicited' });
  expect(send).not.toHaveBeenCalled();
  room.authorizeSpeech(first.turnId, 7, 'One job.');
  await speaker.speak(first.turnId, 8);
  expect(original.say).not.toHaveBeenCalled();
  await speaker.speak(first.turnId, 7);
  await speaker.speak(first.turnId, 7);
  expect(original.say).toHaveBeenCalledTimes(1);
  original.push({ audio: 'pcm' });
  expect(send).toHaveBeenCalledWith({ audio: 'pcm', turnId: first.turnId, agentId: 7, source: 'agent' });
  original.push({ turnComplete: true });
  room.finish(first.turnId);
  const second = room.begin('two');
  room.select(second.turnId, 7, 'female');
  room.authorizeSpeech(second.turnId, 7, 'Two jobs.');
  await speaker.speak(second.turnId, 7);
  expect(connections).toHaveLength(1);
  room.interrupt(second.turnId);
  await Promise.resolve();
  expect(original.close).toHaveBeenCalledTimes(1);
  const third = room.begin('three');
  room.select(third.turnId, 7, 'female');
  room.authorizeSpeech(third.turnId, 7, 'Three.');
  await speaker.speak(third.turnId, 7);
  send.mockClear();
  original.push({ audio: 'stale' });
  original.push({ turnComplete: true });
  expect(send).not.toHaveBeenCalled();
  connections[1].push({ audio: 'new' });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ audio: 'new', turnId: third.turnId }));
  room.finish(third.turnId);
  speaker.close();
});

test('bounded tool input, concise default, explicit detail, and a deadline for stalled reads', async () => {
  expect(meetingToolData({ rows: Array(1000).fill('a'.repeat(5000)) }).length).toBeLessThanOrEqual(1200);
  expect(meetingReply('One. One. Two. Three. Four. Five.', false)).toBe('One. Two. Three. Four. Five.');
  expect(meetingReply('One. Two. Three. Four. Five. Six.', true)).toContain('Six.');
  await expect(meetingRead(new Promise(() => {}), 10)).rejects.toThrow(/too long/);
});
