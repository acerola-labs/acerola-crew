// Facts about each pose that do not depend on how it is drawn: how many animation frames it has, how long a frame lasts and
// whether the character sits for it.
import type { Pose } from '../../api.type';

/** Number of animation frames of each pose. */
export const POSE_FRAMES: Readonly<Record<Pose, number>> = {
  stand: 2,
  walk: 4,
  run: 4,
  sit: 2,
  type: 4,
  sleep: 2,
  drink: 2,
  use: 2,
  raise_hand: 2,
  talk: 2,
  stretch: 2,
  read: 2,
  play: 2,
  wait: 2,
  cheer: 2,
  laugh: 2,
  game: 2,
  rps: 2,
  groom: 2,
  sulk: 2,
};

/** How long each frame of the pose is shown, in milliseconds. */
export const POSE_DURATION: Readonly<Record<Pose, number>> = {
  stand: 650,
  walk: 140,
  run: 95,
  sit: 800,
  type: 120,
  sleep: 1000,
  drink: 700,
  use: 380,
  raise_hand: 320,
  talk: 280,
  stretch: 800,
  read: 1100,
  play: 200,
  wait: 480,
  cheer: 260,
  laugh: 190,
  game: 150,
  rps: 300,
  groom: 420,
  sulk: 1300,
};

/** Poses that only make sense seated: the character is always on a seat. */
const ALWAYS_SEATED: ReadonlySet<Pose> = new Set<Pose>(['sit', 'type', 'sleep', 'wait']);

/** Poses that need the character on their feet: a request to seat them is ignored. */
const NEVER_SEATED: ReadonlySet<Pose> = new Set<Pose>(['walk', 'run', 'stretch', 'play', 'groom']);

/**
 * Whether the character is drawn seated. Some poses force it (typing at a desk), some forbid it (walking), and the rest
 * follow the `seated` flag of the request (a raised hand works both standing and seated).
 */
export function isSeated(pose: Pose, seated?: boolean): boolean {
  return ALWAYS_SEATED.has(pose) || (!!seated && !NEVER_SEATED.has(pose));
}

/** The frame to draw for a request: the animation loops, so any whole number (negative too) maps to a valid frame. */
export function frameInLoop(pose: Pose, frame: number): number {
  const count = POSE_FRAMES[pose];
  return ((Math.floor(frame) % count) + count) % count;
}
