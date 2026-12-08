// Planning: when a character has nothing queued it decides the next plan (light the room, go home, go for an outing...), and
// how a running plan is interrupted or discarded.
import type { Dir, HeldItem, Pose } from '../../art/api.type';
import { TILE } from '../constants.data';
import { personaFor } from '../social/persona.module';
import { idleSitMs, shouldRun, type Mode } from './behavior.module';
import { facing, type Character } from './character.module';
import type { RoomState } from './room-state.module';
import type { TilePos } from './sim-math.util';
import { assignHome, hasFreeSeat, lobbyTile, overflowFree, overflowTile } from './sim-placement.module';
import { planDeliver, planLeave } from './sim-plan-exit.module';
import { planOuting } from './sim-outing.module';
import { releaseClaim, switchClaimValid } from './sim-occupancy.module';
import { pushLeave, releaseTemp, scheduleNextOuting } from './sim-temp.module';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** How long (ms) a stall step that has not finished yet may still last once it is interrupted. */
const STALL_INTERRUPT_MS = 2000;
/** Which steps can be dropped at any moment; the others must finish first (the character is mid-animation). */
const INTERRUPTIBLE: Record<Step['t'], boolean> = {
  go: true,
  enter: false,
  exit: false,
  act: true,
  until: true,
  elevOut: false,
  elevIn: false,
  stall: false,
  switch: false,
  gather: true,
  do: true,
  remove: false,
};
/** Ranges of the "waiting for a room" and "no free seat" idle steps (ms). */
const LOBBY_WAIT = { min: 800, max: 4000 };
const OVERFLOW_WAIT = { min: 1500, max: 12_000 };
/** How long to wait for the arriving subagent to reach the desk before sitting again (ms). */
const DELEGATE_TALK = { min: 2600, max: 7500 };
const DELEGATE_ICON_MS = 2600;
/** How long to wait for the room to be ready, and the maximum time, before pressing the switch (ms). */
const SWITCH_READY_MAX_MS = 6000;
/** Horizontal/vertical middle of a room (tiles from its corner) that standing workers face. */
const ROOM_CENTER = { x: 5, y: 6 };
/** Multiplier of the idle sitting time between invitations while waiting for a shell. */
const SHELL_SOCIAL_FACTOR = 1.3;
/** Base chance and sociability weight of accepting company while waiting for a shell. */
const SHELL_COMPANY_BASE = 0.5;
const SHELL_COMPANY_WEIGHT = 0.4;
/** Poses of a character working standing up, by mode (default: stand). */
const OVERFLOW_POSE: Partial<Record<Mode, Pose>> = { wait: 'raise_hand', work: 'read' };
/** What a character working standing up holds, by mode (default: nothing). */
const OVERFLOW_HELD: Partial<Record<Mode, HeldItem>> = { work: 'laptop' };
/** Planners of the modes that ignore the room: leaving the building and delivering a result. */
const MODE_PLANNERS: Partial<Record<Mode, (sim: Sim, character: Character, now: number) => boolean>> = {
  leave: planLeave,
  deliver: planDeliver,
};

/** Can the step be dropped at any moment? */
export function interruptible(step: Step): boolean {
  return INTERRUPTIBLE[step.t];
}

/** Discards the queue (and leaves the gathering, if in one). */
export function clearPlan(sim: Sim, character: Character): void {
  character.queue.length = 0;
  character.step = null;
  character.thinkAt = 0;
  releaseTemp(sim, character);
  // the 'do' step that would release the switch was dropped with the queue: without this the claim leaks and nobody
  // else turns the room light on (or off) for as long as this character exists
  const room = sim.rooms.get(character.roomId);
  if (room && room.switchClaim === character.id) room.switchClaim = null;
  if (character.gathering) sim.social.leave(character, sim.now);
  character.chatUntil = 0;
}

/** Interrupts the current plan (respecting steps that must finish). */
export function interrupt(sim: Sim, character: Character): void {
  if (character.step && !interruptible(character.step)) {
    character.replan = true;
    if (character.step.t === 'stall' && character.step.phase <= 1)
      character.stallUntil = Math.min(character.stallUntil ?? 0, sim.now + STALL_INTERRUPT_MS);
    return;
  }
  clearPlan(sim, character);
}

/** Waits at the reception (no room yet: waiting for a slot). */
function planLobby(sim: Sim, character: Character, room: RoomState | undefined): boolean {
  const tile = lobbyTile(sim, character);
  character.queue.push(
    { t: 'go', tx: tile.x, ty: tile.y },
    { t: 'until', cond: () => !!room && room.present, minMs: LOBBY_WAIT.min, maxMs: LOBBY_WAIT.max, dir: 'down' },
  );
  return true;
}

/** The tile the character already stands on, if it is still a good place to keep working standing up. */
function currentStandTile(sim: Sim, character: Character): TilePos | null {
  const tile = character.standTile;
  if (!tile || character.atSpot || character.tx !== tile.x || character.ty !== tile.y) return null;
  return overflowFree(sim, { x: character.tx, y: character.ty }, character) ? tile : null;
}

/**
 * Full room (every seat reserved): works standing up inside the own room, in a free corner, until a seat frees up. Never
 * wanders around the reception.
 */
function planOverflow(sim: Sim, character: Character, room: RoomState): boolean {
  const tile = currentStandTile(sim, character) ?? overflowTile(sim, character, room);
  if (!tile) return planLobby(sim, character, room);
  character.standTile = tile;
  character.arriving = false;
  const steps: Step[] = [];
  pushLeave(character, steps);
  const rect = room.layout.rect;
  // facing the middle of the room (where the desks are)
  const dir: Dir = facing(tile.x * TILE, tile.y * TILE, (rect.x + ROOM_CENTER.x) * TILE, (rect.y + ROOM_CENTER.y) * TILE);
  if (tile.x !== character.tx || tile.y !== character.ty || character.atSpot) {
    const distance = Math.abs(tile.x - character.tx) + Math.abs(tile.y - character.ty);
    steps.push({ t: 'go', tx: tile.x, ty: tile.y, dir, run: shouldRun(distance, character.mode) });
  }
  // waiting for a shell standing up: just the hourglass (the waiting pose is a seated one)
  const pose = OVERFLOW_POSE[character.mode] ?? 'stand';
  const held = OVERFLOW_HELD[character.mode] ?? 'none';
  steps.push({
    t: 'until',
    cond: () => hasFreeSeat(sim, room, character),
    minMs: OVERFLOW_WAIT.min,
    maxMs: OVERFLOW_WAIT.max,
    pose,
    held,
    dir,
  });
  character.queue.push(...steps);
  return true;
}

/** Walks (or runs, when far) back to the home desk. */
function planGoHome(sim: Sim, character: Character): boolean {
  const home = sim.spots.get(character.homeSpot);
  if (!home) return false;
  const steps: Step[] = [];
  pushLeave(character, steps);
  const distance = Math.abs(home.tx - character.tx) + Math.abs(home.ty - character.ty);
  // whoever just arrived walks (unless the user is needed); afterwards runs when far away
  const run = shouldRun(distance, character.mode) && (!character.arriving || character.mode === 'wait');
  steps.push({ t: 'go', tx: home.tx, ty: home.ty, run, held: 'none' }, { t: 'enter', spot: home.id });
  if (character.mode === 'idle') steps.push({ t: 'do', fn: () => scheduleNextOuting(sim, character) });
  character.queue.push(...steps);
  return true;
}

/** Is the room dark with nobody on the way to turn the light on? */
function needsLight(sim: Sim, room: RoomState): boolean {
  return !room.lightOn && room.phase !== 'dismantling' && !switchClaimValid(sim, room);
}

/** The first to arrive in a dark room claims the switch and walks over to turn the light on. */
function claimLightSwitch(sim: Sim, character: Character, room: RoomState): boolean {
  room.switchClaim = character.id;
  const switchSpot = room.layout.spots.find((spot) => spot.kind === 'switch');
  if (!switchSpot) return false;
  const steps: Step[] = [];
  pushLeave(character, steps);
  steps.push(
    {
      t: 'go',
      tx: switchSpot.tx,
      ty: switchSpot.ty,
      fx: switchSpot.x,
      fy: switchSpot.y,
      dir: switchSpot.dir,
      run: character.mode === 'wait',
    },
    { t: 'until', cond: () => room.phase === 'ready', minMs: 0, maxMs: SWITCH_READY_MAX_MS, dir: switchSpot.dir },
    { t: 'switch', room: room.id, on: true, phase: 0 },
    { t: 'do', fn: () => releaseClaim(room, character) },
  );
  character.queue.push(...steps);
  return true;
}

/** Idle at the desk: after a while goes out for a walk (a gathering, coffee, a chat...). */
function tryIdleOuting(sim: Sim, character: Character, now: number): boolean {
  if (!character.nextOutingAt) character.nextOutingAt = now + idleSitMs(character.rng, sim.options().liveliness);
  if (now < character.nextOutingAt) return false;
  if (planOuting(sim, character, now)) return true;
  character.nextOutingAt = now + idleSitMs(character.rng, sim.options().liveliness);
  return false;
}

/** Waiting for a shell: leaves the desk only for a gathering (alone, stays with the popcorn). */
function tryShellGathering(sim: Sim, character: Character, now: number): boolean {
  const interval = (): number => idleSitMs(character.rng, sim.options().liveliness) * SHELL_SOCIAL_FACTOR;
  if (!character.nextSocialAt) character.nextSocialAt = now + interval();
  if (now < character.nextSocialAt) return false;
  character.nextSocialAt = now + interval();
  const persona = personaFor(character.info.seed);
  return (
    sim.social.hasCompany(character, now) &&
    character.rng() < SHELL_COMPANY_BASE + persona.sociability * SHELL_COMPANY_WEIGHT &&
    sim.social.tryInitiate(character, now, true)
  );
}

/** At the desk with nothing queued: possible outings by mode. */
function planAtDesk(sim: Sim, character: Character, now: number): boolean {
  if (character.mode === 'idle' && !sim.longIdle(character, now) && tryIdleOuting(sim, character, now)) return true;
  return character.mode === 'shell' && tryShellGathering(sim, character, now);
}

/** Decides the next plan. Returns true if something was planned. */
export function think(sim: Sim, character: Character, now: number): boolean {
  if (character.gone) return false;
  const modePlanner = MODE_PLANNERS[character.mode];
  if (modePlanner) return modePlanner(sim, character, now);
  const room = sim.rooms.get(character.roomId);
  if (!room || !room.present) return planLobby(sim, character, room);
  assignHome(sim, character);
  if (!character.homeSpot) return planOverflow(sim, character, room);
  character.standTile = null;
  // dark room: the first to arrive turns the light on
  if (needsLight(sim, room) && claimLightSwitch(sim, character, room)) return true;
  if (character.atSpot !== character.homeSpot) return planGoHome(sim, character);
  character.arriving = false;
  return planAtDesk(sim, character, now);
}

/** A main agent delegated to a subagent: stands up and "explains" the task to whoever arrives. */
export function planDelegate(sim: Sim, character: Character, now: number): void {
  if (character.step || character.queue.length || character.atSpot !== character.homeSpot || !character.homeSpot) return;
  const room = sim.rooms.get(character.roomId);
  const door = room?.layout.door;
  const dir: Dir = door ? facing(character.x, character.y, (door.x + door.w / 2) * TILE, (door.y + door.h / 2) * TILE) : 'down';
  const home = character.homeSpot;
  character.queue.push(
    { t: 'exit' },
    {
      // standing, facing the door, "explaining" the task to whoever arrives ('raise_hand' and the hand icon stay
      // reserved for when the agent needs the user)
      t: 'until',
      cond: () => ![...sim.chars.values()].some((other) => other.info.parentId === character.id && other.arriving),
      minMs: DELEGATE_TALK.min,
      maxMs: DELEGATE_TALK.max,
      pose: 'talk',
      held: 'none',
      dir,
    },
    { t: 'go', tx: character.tx, ty: character.ty },
    { t: 'enter', spot: home },
  );
  character.setIcon('chat', DELEGATE_ICON_MS, now);
}
