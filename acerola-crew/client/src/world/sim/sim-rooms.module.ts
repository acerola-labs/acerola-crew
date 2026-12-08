// Life of the rooms: creating them, advancing construction/dismantling, closing the gaps between rooms by moving the farthest
// one in (leaving a ghost behind) and keeping each room's summary (accounts, kanban board).
import type { AgentStatus, RoomInfo } from '../../../../shared/types.type';
import { COMPACT_DELAY_MS, DISMANTLE_DELAY_MS } from '../constants.data';
import { inRect } from '../layout/geometry.util';
import { layoutProjectRoom } from '../layout/room.util';
import type { AreaLayout } from '../layout/types.type';
import { canDismantle, roomActivity } from './behavior.module';
import type { Character } from './character.module';
import { RoomState } from './room-state.module';
import { FALLBACK_THEME, GHOST_OWNER, SETTLED_AGO_MS } from './sim-constants.data';
import { pendingSteps } from './sim-math.util';
import { occupants, switchClaimValid } from './sim-occupancy.module';
import { interrupt } from './sim-plan.module';
import { relayout } from './sim-layout.module';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** How long (ms) after the room was unlisted a lit, empty room with nobody to turn the light off is forced dark. */
const ORPHAN_LIGHT_OFF_MS = 2500;
/** Light level (0..1) under which the room counts as dark. */
const DARK_LEVEL = 0.01;
/** Kanban board: at most this many items are kept per room. */
const BOARD_LIMIT = 15;
/** How the room light was last set on a room that just got rebuilt: long ago, so it does not fade. */
const LONG_AGO = -1e9;

/** What changes in a character's plan when a room moves: the old room, its ghost, the matching spots and the old layout. */
interface RoomMove {
  room: RoomState;
  ghostId: string;
  alias: Map<string, string>;
  before: AreaLayout;
}

/** The lowest slot without a room (counting the ones still dismantling). */
export function freeSlot(sim: Sim): number {
  const used = new Set<number>();
  for (const room of sim.rooms.values()) if (room.phase !== 'gone') used.add(room.slot);
  let slot = 0;
  while (used.has(slot)) slot++;
  return slot;
}

/** Creates the state of a new room from its server info: its theme (a fallback if the art fails) and its layout. */
export function createRoom(sim: Sim, info: RoomInfo, first: boolean, now: number): RoomState {
  let theme = FALLBACK_THEME;
  try {
    theme = sim.art.roomTheme(info.seed) ?? FALLBACK_THEME;
  } catch {
    theme = FALLBACK_THEME;
  }
  // the first free slot of the building (the server slot only gives the order of arrival)
  const slot = freeSlot(sim);
  const layout = layoutProjectRoom({ id: info.id, slot, seed: info.seed }, theme);
  const room = new RoomState(info, theme, layout, first ? 'ready' : 'building', now, first, slot);
  sim.rooms.set(info.id, room);
  return room;
}

/** Accounts present and kanban board of every room. */
export function refreshRoomInfo(sim: Sim): void {
  for (const room of sim.rooms.values()) {
    const members = [...sim.chars.values()].filter((character) => character.roomId === room.id && !character.leaving);
    room.accounts = [...new Set(members.map((character) => character.info.account))].sort();
    const tasks = members.filter((character) => character.info.kind === 'main').flatMap((character) => character.info.tasks);
    room.board = tasks.slice(0, BOARD_LIMIT).map((task) => ({ status: task.status }));
  }
}

/** Statuses of the characters of each room (the ones that are not leaving). */
function statusesByRoom(sim: Sim): Map<string, AgentStatus[]> {
  const statuses = new Map<string, AgentStatus[]>();
  for (const character of sim.chars.values()) {
    if (character.leaving || character.gone) continue;
    const list = statuses.get(character.roomId);
    if (list) list.push(character.info.status);
    else statuses.set(character.roomId, [character.info.status]);
  }
  return statuses;
}

/** An unlisted room with nobody left: turns the light off if nobody will, and starts dismantling once every condition holds long enough. */
function considerDismantling(sim: Sim, room: RoomState, now: number): void {
  const count = occupants(sim, room);
  // safety: empty room with the light on and nobody to turn it off
  if (count === 0 && room.lightOn && !switchClaimValid(sim, room) && now - room.unlistedAt > ORPHAN_LIGHT_OFF_MS) room.setLight(false, now);
  const ready = canDismantle(
    {
      listed: room.listed,
      occupants: count,
      lightOn: room.lightOn,
      dark: room.light(now) <= DARK_LEVEL,
      unlistedForMs: now - room.unlistedAt,
    },
    0,
  );
  if (!ready) room.readyToDismantleAt = 0;
  else if (!room.readyToDismantleAt) room.readyToDismantleAt = now;
  else if (now - room.readyToDismantleAt >= DISMANTLE_DELAY_MS) room.setPhase('dismantling', now);
}

/** Advances the room's animation phases; true when it just became gone (the building must be re-laid out). */
function advanceRoom(sim: Sim, room: RoomState, now: number): boolean {
  let vanished = false;
  if (room.phase === 'building' && room.progress(now) >= 1) room.setPhase('ready', now);
  if (room.phase === 'dismantling' && room.progress(now) >= 1) {
    room.setPhase('gone', now);
    vanished = true;
  }
  if (!room.listed && (room.phase === 'ready' || room.phase === 'building')) considerDismantling(sim, room, now);
  return vanished;
}

/** Per-frame update of the rooms: activity, phases, removals and the compaction of gaps. */
export function updateRooms(sim: Sim, now: number): void {
  let dirty = false;
  const statuses = statusesByRoom(sim);
  for (const room of sim.rooms.values()) {
    room.setActivity(roomActivity(statuses.get(room.id) ?? []), now);
    if (advanceRoom(sim, room, now)) dirty = true;
  }
  for (const [id, room] of sim.rooms) {
    if (room.phase === 'gone') {
      sim.rooms.delete(id);
      dirty = true;
    }
  }
  if (dirty) relayout(sim);
  compact(sim, now);
}

/** The farthest room that could move into the free slot, or null. */
function farthestMovable(sim: Sim, free: number): RoomState | null {
  let far: RoomState | null = null;
  for (const room of sim.rooms.values()) {
    if (room.slot > free && !room.ghost && room.listed && room.phase === 'ready' && (!far || room.slot > far.slot)) far = room;
  }
  return far;
}

/**
 * No gaps between rooms: when a slot becomes free before the last room (a terminal closed and its room was dismantled), the
 * farthest room moves into it after COMPACT_DELAY_MS. One room at a time, only a ready room with its session open; the
 * building shrinks when the old address is dismantled.
 */
function compact(sim: Sim, now: number): void {
  const free = freeSlot(sim);
  const far = farthestMovable(sim, free);
  if (!far) {
    sim.gapSince = 0;
    return;
  }
  if (!sim.gapSince) sim.gapSince = now;
  if (now - sim.gapSince < COMPACT_DELAY_MS) return;
  sim.gapSince = 0;
  moveRoom(sim, far, free, now);
}

/** Leaves the old address behind as a ghost room: same look, lit as the room was, waiting to empty out and be dismantled. */
function makeGhost(sim: Sim, room: RoomState, now: number): { ghostId: string; ghostLayout: AreaLayout } {
  const ghostId = `${room.id}#mudança${++sim.moveSeq}`;
  const ghostLayout = layoutProjectRoom({ id: ghostId, slot: room.slot, seed: room.seed }, room.theme);
  const ghost = new RoomState({ ...room.info, id: ghostId, seed: room.seed }, room.theme, ghostLayout, 'ready', now, false, room.slot);
  ghost.ghost = true;
  ghost.listed = false;
  ghost.unlistedAt = now;
  ghost.lightOn = room.lightOn;
  ghost.lightAt = room.lightAt;
  sim.rooms.set(ghostId, ghost);
  return { ghostId, ghostLayout };
}

/** The layout is deterministic by seed: the i-th spot of the ghost is the i-th spot of the old room (same kind). */
function aliasSpots(before: AreaLayout, ghostLayout: AreaLayout): Map<string, string> {
  const alias = new Map<string, string>();
  before.spots.forEach((spot, index) => {
    const twin = ghostLayout.spots[index];
    if (twin && twin.kind === spot.kind) alias.set(spot.id, twin.id);
  });
  return alias;
}

/** Points a queued step of the old room at the ghost; true when the step belonged to the old room. */
function retargetStep(step: Step, move: RoomMove): boolean {
  if (step.t === 'enter' && move.alias.has(step.spot)) {
    step.spot = move.alias.get(step.spot)!;
    return true;
  }
  if (step.t === 'switch' && step.room === move.room.id) {
    step.room = move.ghostId;
    return true;
  }
  return step.t === 'go' && inRect(move.before.rect, step.tx, step.ty);
}

/**
 * Moves a character's plan to the ghost: whoever sits or is on the way to a spot of the room uses the equivalent ghost spot,
 * stands up from there and walks; a plan toward the old room becomes stale and is dropped.
 */
function retargetCharacter(sim: Sim, character: Character, move: RoomMove): void {
  let touched = false;
  if (character.atSpot && move.alias.has(character.atSpot)) {
    character.atSpot = move.alias.get(character.atSpot)!;
    touched = true;
  }
  // on the way to a spot, the switch or a corner of the old room: the plan is stale (the step that cannot be interrupted
  // ends at the old address: sits on the ghost, touches the ghost's light)
  for (const step of pendingSteps(character)) touched = retargetStep(step, move) || touched;
  if (character.tempSpots.some((id) => move.alias.has(id))) touched = true;
  if (touched || (character.roomId === move.room.id && character.standTile) || inRect(move.before.rect, character.tx, character.ty)) {
    character.standTile = null;
    interrupt(sim, character);
  }
}

/**
 * Moves the room to another slot: it is built again there (dark; the first to arrive turns the light on) and the old address
 * becomes a ghost room that waits to empty out, turns the light off and is dismantled. The spots keep their ids (each one
 * still has its desk, now in the new room); whoever sits or is on the way to a spot of the room uses the equivalent ghost
 * spot, stands up from there and walks.
 */
export function moveRoom(sim: Sim, room: RoomState, slot: number, now: number): void {
  const before = room.layout;
  const { ghostId, ghostLayout } = makeGhost(sim, room, now);
  const move: RoomMove = { room, ghostId, alias: aliasSpots(before, ghostLayout), before };
  room.slot = slot;
  room.layout = layoutProjectRoom({ id: room.id, slot, seed: room.seed }, room.theme);
  room.setPhase('building', now);
  room.lightOn = false;
  room.lightAt = LONG_AGO;
  room.switchClaim = null;
  room.readyToDismantleAt = 0;
  room.version++;
  relayout(sim);
  // the ghost's spots belong to nobody (no outing or gathering will end up there)
  for (const spot of ghostLayout.spots) sim.spots.reserve(spot.id, GHOST_OWNER);
  for (const character of sim.chars.values()) if (!character.gone) retargetCharacter(sim, character, move);
}

/** Instant settle of a room for the fast-forward: finishes its animations and dates its light long ago. */
export function settleRoom(room: RoomState, now: number): void {
  if (room.phase === 'building') room.setPhase('ready', now - SETTLED_AGO_MS);
  if (room.phase === 'dismantling') room.setPhase('gone', now);
  room.lightAt = now - SETTLED_AGO_MS;
}
