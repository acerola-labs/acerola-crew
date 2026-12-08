// The Visit scene: the visitor character (arriving, walking by keyboard or click, leaving through the elevator) and the
// building lights while visiting.
import type { AgentInfo } from '../../../../shared/types.type';
import { RUN_SPEED, WALK_SPEED } from '../constants.data';
import { Character } from './character.module';
import type { Elevator } from './elevator.module';
import type { RoomState } from './room-state.module';
import { SETTLED_AGO_MS } from './sim-constants.data';
import { occupants, switchClaimValid } from './sim-occupancy.module';
import { beginElevatorArrival } from './sim-placement.module';
import { runStep } from './sim-step.module';
import type { Sim } from './sim.module';
import type { VisitLight } from './sim.type';
import { EXIT_RADIUS, NO_INTENT, stepFree, tileAt, VISITOR_LANYARD, type VisitorIntent } from './visitor.module';

/** An elevator with its distance to the visitor and the tile in front of it. */
interface NearestElevator {
  elevator: Elevator;
  distance: number;
  tx: number;
  ty: number;
}

/** What a visit light does to one room, switching at the given instant. */
type VisitLightRule = (sim: Sim, room: RoomState, switchedAt: number) => void;

/** 'away': turns off the lit rooms with nobody in them (and nobody on the way to the switch). */
function darkenEmptyRoom(sim: Sim, room: RoomState, switchedAt: number): void {
  if (room.lightOn && occupants(sim, room) === 0 && !switchClaimValid(sim, room)) room.setLight(false, switchedAt);
}

/** 'discreet': lights the ready rooms that are dark. */
function lightReadyRoom(_sim: Sim, room: RoomState, switchedAt: number): void {
  if (!room.lightOn && room.phase === 'ready') room.setLight(true, switchedAt);
}

/** The rule of each visit light that changes anything ('live' leaves the lights to the characters). */
const VISIT_LIGHT_RULES: Record<Exclude<VisitLight, 'live'>, VisitLightRule> = { away: darkenEmptyRoom, discreet: lightReadyRoom };

/** Is the visitor in an elevator (arriving or leaving): it neither walks nor leaves again. A missing visitor counts as busy. */
export function visitorBusy(sim: Sim): boolean {
  const visitor = sim.visitor;
  if (!visitor || visitor.gone) return true;
  return visitor.leaving || [visitor.step, ...visitor.queue].some((step) => step?.t === 'elevOut' || step?.t === 'elevIn');
}

/** The visitor appears in the reception elevator and steps out to the hall (null removes the visitor). */
export function setVisitor(sim: Sim, info: AgentInfo | null, now: number): Character | null {
  const old = sim.visitor;
  if (old) for (const elevator of sim.elevators) elevator.release(old.id, now);
  sim.visitor = null;
  sim.visitorIntent = { ...NO_INTENT };
  if (!info) return null;
  let appearance;
  try {
    appearance = { ...sim.art.appearanceFromSeed(info.seed, { look: info.look, sub: false, parts: info.parts }), lanyard: VISITOR_LANYARD };
  } catch {
    return null;
  }
  const elevator = sim.elevators[0];
  const spot = elevator ? sim.spots.get(elevator.spotId) : undefined;
  if (!elevator || !spot) return null;
  const character = new Character(info, appearance);
  beginElevatorArrival(character, elevator, spot, now);
  character.queue.push({ t: 'elevOut', elev: elevator.index, phase: 0 });
  sim.visitor = character;
  return character;
}

/** The visitor walks to a tile (click; the keyboard cancels it). */
export function visitorWalkTo(sim: Sim, tileX: number, tileY: number, run: boolean): boolean {
  const visitor = sim.visitor;
  if (!visitor || visitorBusy(sim)) return false;
  visitor.queue.length = 0;
  visitor.step = null;
  visitor.queue.push({ t: 'go', tx: tileX, ty: tileY, run });
  return true;
}

/** The elevator near the visitor (within EXIT_RADIUS tiles of its front), or null: from there it can leave the building. */
export function visitorElevator(sim: Sim): Elevator | null {
  const visitor = sim.visitor;
  if (!visitor || visitorBusy(sim)) return null;
  const tile = tileAt(visitor.x, visitor.y);
  for (const elevator of sim.elevators) {
    const spot = sim.spots.get(elevator.spotId);
    if (spot && Math.hypot(spot.tx - tile.x, spot.ty - tile.y) <= EXIT_RADIUS) return elevator;
  }
  return null;
}

/** The elevator closest to a tile. */
function nearestElevator(sim: Sim, tile: { x: number; y: number }): NearestElevator | null {
  let best: NearestElevator | null = null;
  for (const elevator of sim.elevators) {
    const spot = sim.spots.get(elevator.spotId);
    if (!spot) continue;
    const distance = Math.hypot(spot.tx - tile.x, spot.ty - tile.y);
    if (!best || distance < best.distance) best = { elevator, distance, tx: spot.tx, ty: spot.ty };
  }
  return best;
}

/** The visitor walks into the nearest elevator and vanishes; `done` runs when the door closes (the scene then calls `leave`). */
export function visitorExit(sim: Sim, done: () => void): boolean {
  const visitor = sim.visitor;
  if (!visitor || visitorBusy(sim)) return false;
  const best = nearestElevator(sim, tileAt(visitor.x, visitor.y));
  if (!best) return false;
  visitor.queue.length = 0;
  visitor.step = null;
  visitor.leaving = true;
  sim.visitorIntent = { ...NO_INTENT };
  visitor.queue.push({ t: 'go', tx: best.tx, ty: best.ty }, { t: 'elevIn', elev: best.elevator.index, phase: 0 }, { t: 'do', fn: done });
  return true;
}

/**
 * Visit lights (see VisitLight): 'away' turns the rooms with nobody dark; 'discreet' lights the ready rooms. 'live' does
 * nothing (whoever arrives turns the light on, the last to leave turns it off). `instant`: no transition (entering the building).
 */
export function applyVisitLight(sim: Sim, now: number, instant = false): void {
  if (!sim.visit || sim.visitLight === 'live') return;
  const lightRule = VISIT_LIGHT_RULES[sim.visitLight];
  const switchedAt = instant ? now - SETTLED_AGO_MS : now;
  for (const room of sim.rooms.values()) if (room.present && !room.ghost) lightRule(sim, room, switchedAt);
}

/** Free keyboard walking (with collision); the click path is forgotten. */
function walkWithKeyboard(sim: Sim, visitor: Character, intent: VisitorIntent, delta: number): void {
  visitor.queue.length = 0;
  visitor.step = null;
  const result = stepFree(
    sim.building.grid,
    { x: visitor.x, y: visitor.y, dir: visitor.dir },
    intent,
    (intent.run ? RUN_SPEED : WALK_SPEED) * delta,
  );
  visitor.x = result.x;
  visitor.y = result.y;
  visitor.dir = result.dir;
  const tile = tileAt(visitor.x, visitor.y);
  visitor.tx = tile.x;
  visitor.ty = tile.y;
  visitor.setPose(result.moved ? (intent.run ? 'run' : 'walk') : 'stand');
}

/** Runs the visitor's queue (elevator, click path), standing when there is nothing to do. */
function runQueuedStep(sim: Sim, visitor: Character, delta: number, now: number): void {
  if (!visitor.step) {
    visitor.step = visitor.queue.shift() ?? null;
    visitor.stepT = 0;
    visitor.stepStarted = false;
  }
  if (!visitor.step) {
    visitor.setPose('stand');
    return;
  }
  const done = runStep(sim, visitor, visitor.step, { delta, now });
  visitor.stepT += delta * 1000;
  if (done) visitor.step = null;
  if (visitor.arriving && !visitor.step && !visitor.queue.length) visitor.arriving = false;
}

/** Per-frame update of the visitor: the keyboard walks freely; otherwise the queued step (elevator, click path). */
export function runVisitor(sim: Sim, visitor: Character, delta: number, now: number): void {
  visitor.animT += delta * 1000;
  if (visitor.icon && now >= visitor.iconUntil) visitor.icon = null;
  const intent = sim.visitorIntent;
  if (!visitorBusy(sim) && (intent.dx || intent.dy)) walkWithKeyboard(sim, visitor, intent, delta);
  else runQueuedStep(sim, visitor, delta, now);
}
