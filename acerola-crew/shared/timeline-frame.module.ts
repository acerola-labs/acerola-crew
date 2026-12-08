// Frames: the complete state at an instant, built from a snapshot, written as a keyframe and read back.
import { compactAccount, compactAgent, compactRoom } from './timeline-compact.module';
import type { TimelineFrame, TimelineKeyframe } from './timeline.type';
import type { OfficeSnapshot } from './types.type';

/** Version of the record format (written in every keyframe). */
export const TIMELINE_VERSION = 1;

/** Agents, rooms and accounts of the demo mode use the "demo:" prefix (see Office.setDemo). */
export const isDemoId = (id: string): boolean => id.startsWith('demo:');

/** The frame of an office snapshot, compacted; `isDemo` says which ids belong to the demo mode. */
export function compactSnapshot(snap: OfficeSnapshot, isDemo: (id: string) => boolean = isDemoId): TimelineFrame {
  return {
    rooms: new Map(snap.rooms.map((room) => [room.id, compactRoom(room, isDemo(room.id))])),
    agents: new Map(snap.agents.map((agent) => [agent.id, compactAgent(agent, isDemo(agent.id))])),
    accounts: new Map(snap.accounts.map((account) => [account.id, compactAccount(account, isDemo(account.id))])),
  };
}

/** The keyframe record of a frame at `timestamp`; `boot` marks the first record after the server came up. */
export function keyframeOf(frame: TimelineFrame, timestamp: number, every: number, boot = false): TimelineKeyframe {
  const keyframe: TimelineKeyframe = {
    t: 'k',
    at: timestamp,
    v: TIMELINE_VERSION,
    every,
    rooms: [...frame.rooms.values()],
    agents: [...frame.agents.values()],
    accounts: [...frame.accounts.values()],
  };
  if (boot) keyframe.boot = true;
  return keyframe;
}

/** The frame a keyframe describes. */
export function frameOf(keyframe: TimelineKeyframe): TimelineFrame {
  return {
    rooms: new Map(keyframe.rooms.map((room) => [room.id, room])),
    agents: new Map(keyframe.agents.map((agent) => [agent.id, agent])),
    accounts: new Map(keyframe.accounts.map((account) => [account.id, account])),
  };
}

/** A frame with nothing in it. */
export function emptyFrame(): TimelineFrame {
  return { rooms: new Map(), agents: new Map(), accounts: new Map() };
}
