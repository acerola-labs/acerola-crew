// The life cycle of a gathering, frame by frame: gathering the members, starting the script, running its beats, flushing the
// scheduled lines and ending it (spots released, stragglers sent back to their desks).
import type { HeldItem, Pose } from '../../art/api.type';
import { beatChat } from './beat-chat.module';
import { beatGame, beatPingPong } from './beat-game.module';
import { beatMirror } from './beat-mirror.module';
import { beatRps } from './beat-rps.module';
import { beatTv } from './beat-tv.module';
import { active, KINDS, ownerTag, type GatherKind, type Gathering, type Member } from './gathering.module';
import { hasTrait, personaFor } from './persona.module';
import { GATHER_TIMEOUT_MS } from './social.config';
import { between } from './social-random.util';
import type { SocialStage } from './social-stage.module';

type Beat = (stage: SocialStage, gathering: Gathering, now: number) => void;

/** The beat of each kind of gathering. */
const BEATS: Readonly<Record<GatherKind, Beat>> = {
  tv: beatTv,
  videogame: beatGame,
  arcade: beatGame,
  pingpong: beatPingPong,
  kitchen: beatChat,
  talk: beatChat,
  rps: beatRps,
  mirror: beatMirror,
};

/** How a member stands while the gathering runs: the pose and what they hold. */
interface BasePose {
  pose: Pose;
  held: HeldItem;
}

type BasePoseRule = (stage: SocialStage, gathering: Gathering, member: Member) => BasePose;

/** Chance that a character who is not a series or nap type also gets popcorn. */
const POPCORN_CHANCE = 0.3;
/** Chance of the lipstick (otherwise the comb) at the mirror. */
const LIPSTICK_CHANCE = 0.5;

const STAND: BasePose = { pose: 'stand', held: 'none' };

const BASE_POSES: Readonly<Record<GatherKind, BasePoseRule>> = {
  // popcorn for the series/nap types (and sometimes for the others)
  tv: (stage, gathering, member) => {
    const char = stage.charOf(member);
    const persona = char ? personaFor(char.info.seed) : null;
    const popcorn = !!persona && (hasTrait(persona, 'series') || hasTrait(persona, 'sonecas') || gathering.rng() < POPCORN_CHANCE);
    return popcorn ? { pose: 'wait', held: 'popcorn' } : { pose: 'sit', held: 'none' };
  },
  videogame: (_stage, _gathering, member) =>
    member.role === 'player' ? { pose: 'game', held: 'controller' } : { pose: 'sit', held: 'none' },
  arcade: () => ({ pose: 'use', held: 'none' }),
  pingpong: (_stage, _gathering, member) => (member.role === 'player' ? { pose: 'play', held: 'paddle' } : STAND),
  kitchen: (_stage, _gathering, member) => ({ pose: 'sit', held: member.carry }),
  mirror: (_stage, gathering) => ({ pose: 'groom', held: gathering.rng() < LIPSTICK_CHANCE ? 'lipstick' : 'comb' }),
  talk: () => STAND,
  rps: () => STAND,
};

/** The base pose of a member while the gathering rolls. */
export function basePose(stage: SocialStage, gathering: Gathering, member: Member): void {
  const { pose, held } = BASE_POSES[gathering.kind](stage, gathering, member);
  member.pose = pose;
  member.held = held;
}

/** When a gathering ends by itself and when its first beat comes (milliseconds after it starts; ranges are drawn). */
interface Timing {
  /** Length of the gathering (none = it ends by score). */
  lasts?: readonly [number, number];
  firstBeat: number | readonly [number, number];
}

const TIMINGS: Readonly<Record<GatherKind, Timing>> = {
  tv: { lasts: [30_000, 65_000], firstBeat: 1_500 },
  kitchen: { lasts: [24_000, 45_000], firstBeat: 500 },
  talk: { lasts: [10_000, 18_000], firstBeat: 400 },
  mirror: { lasts: [6_000, 11_000], firstBeat: [2_000, 3_500] },
  // end of the round
  videogame: { lasts: [7_000, 10_000], firstBeat: 1_200 },
  arcade: { lasts: [7_000, 10_000], firstBeat: 1_200 },
  pingpong: { firstBeat: [1_800, 3_000] },
  rps: { firstBeat: 600 },
};

/** Everyone arrived (or the wait ran out): the gathering starts. */
function beginGathering(stage: SocialStage, gathering: Gathering, now: number): void {
  gathering.phase = 'run';
  gathering.startAt = now;
  for (const member of active(gathering)) basePose(stage, gathering, member);
  const timing = TIMINGS[gathering.kind];
  if (timing.lasts) gathering.until = now + between(gathering.rng, timing.lasts[0], timing.lasts[1]);
  const first = timing.firstBeat;
  gathering.nextAt = now + (typeof first === 'number' ? first : between(gathering.rng, first[0], first[1]));
}

/** Ends a gathering: gives back its spots and sends whoever was still on the way back to the desk. */
export function endGathering(stage: SocialStage, gathering: Gathering): void {
  if (gathering.phase === 'ended') return;
  gathering.phase = 'ended';
  const tag = ownerTag(gathering);
  for (const id of gathering.pool) stage.sim.spots.release(id, tag);
  gathering.pool.length = 0;
  for (const member of gathering.members) {
    if (member.left || member.arrived) continue;
    const char = stage.sim.chars.get(member.id);
    if (char && char.gathering === gathering) stage.sim.clearPlan(char);
  }
}

/** A member who did not arrive in time is dropped from the gathering. */
function dropMember(stage: SocialStage, gathering: Gathering, member: Member): void {
  member.left = true;
  const char = stage.sim.chars.get(member.id);
  if (char && char.gathering === gathering) stage.sim.clearPlan(char);
}

/** While gathering: starts when everyone required arrived; on timeout, goes on with whoever is there (if enough) or gives up. */
function checkStart(stage: SocialStage, gathering: Gathering, now: number): void {
  const required = gathering.members.filter((member) => !member.left && member.role !== 'watcher' && !member.late);
  const ready = required.filter((member) => member.arrived);
  const min = gathering.kind === 'mirror' ? 1 : KINDS[gathering.kind].min;
  if (ready.length === required.length && ready.length >= min) return beginGathering(stage, gathering, now);
  if (now - gathering.createdAt < GATHER_TIMEOUT_MS) return;
  // someone did not arrive: goes on with whoever is there (if possible) or calls it off
  if (!KINDS[gathering.kind].match && ready.length >= min) {
    for (const member of required) if (!member.arrived) dropMember(stage, gathering, member);
    return beginGathering(stage, gathering, now);
  }
  endGathering(stage, gathering);
}

/** Says the lines scheduled for now and keeps the rest. */
function flushPending(stage: SocialStage, gathering: Gathering, now: number): void {
  const later: Gathering['pending'] = [];
  for (const line of gathering.pending) {
    if (now < line.at) {
      later.push(line);
      continue;
    }
    const char = stage.sim.chars.get(line.id);
    if (char) stage.say(char, line.text, now);
  }
  gathering.pending.length = 0;
  gathering.pending.push(...later);
}

/** One frame of one gathering. */
function updateGathering(stage: SocialStage, gathering: Gathering, now: number): void {
  if (gathering.phase === 'ended') return;
  if (gathering.pending.length) flushPending(stage, gathering, now);
  if (gathering.phase === 'gather') return checkStart(stage, gathering, now);
  if (gathering.phase === 'final') {
    if (now >= gathering.until) endGathering(stage, gathering);
    return;
  }
  if (now >= gathering.nextAt) BEATS[gathering.kind](stage, gathering, now);
}

/** The director, once per frame: every gathering advances, and the expired floating texts go away. */
export function updateGatherings(stage: SocialStage, now: number): void {
  for (const gathering of stage.gatherings) updateGathering(stage, gathering, now);
  const floaters = stage.floaters;
  if (!floaters.length) return;
  let kept = 0;
  for (const floater of floaters) if (now < floater.until) floaters[kept++] = floater;
  floaters.length = kept;
}
