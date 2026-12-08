// Fast-forward (coming back from a hidden tab): everything jumps instantly to where it was heading.
import { idleSitMs, isLastInRoom, type Mode } from './behavior.module';
import type { Character } from './character.module';
import { SETTLED_AGO_MS } from './sim-constants.data';
import { occupants } from './sim-occupancy.module';
import { assignHome, placeOverflow, snapTo } from './sim-placement.module';
import { settleRoom, updateRooms } from './sim-rooms.module';
import { releaseTemp } from './sim-temp.module';
import { applyVisitLight } from './sim-visit.module';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** Finishes one kind of step instantly. */
type StepFinisher<K extends Step['t']> = (sim: Sim, character: Character, step: Extract<Step, { t: K }>, now: number) => void;

/** Finishers of every kind of step: the compiler rejects a kind that is missing. */
type StepFinishers = { [K in Step['t']]: StepFinisher<K> };

/** Modes whose character goes back to its desk when the world is fast-forwarded. */
const BACK_AT_DESK: ReadonlySet<Mode> = new Set<Mode>(['work', 'wait', 'idle', 'shell']);
/** How many queued steps a character may finish in a fast-forward (a safety bound), and the same for the visitor. */
const MAX_STEPS_PER_CHARACTER = 60;
const MAX_STEPS_FOR_VISITOR = 10;

/** Forgets the spot the character was at. */
function leaveSpot(character: Character): void {
  character.atSpot = null;
  character.seated = false;
  character.sortY = null;
}

/** Step `go`: arrives at the tile (and at the fine position, facing). */
function finishGo(_sim: Sim, character: Character, step: Extract<Step, { t: 'go' }>): void {
  character.placeAtTile(step.tx, step.ty);
  if (step.fx !== undefined && step.fy !== undefined) {
    character.x = step.fx;
    character.y = step.fy;
  }
  if (step.dir) character.dir = step.dir;
}

/** Step `enter`: sits on the spot. */
function finishEnter(sim: Sim, character: Character, step: Extract<Step, { t: 'enter' }>): void {
  const spot = sim.spots.get(step.spot);
  if (spot) snapTo(character, spot);
}

/** Step `exit`: stands on the approach tile of the spot it was at. */
function finishExit(sim: Sim, character: Character): void {
  const spot = character.atSpot ? sim.spots.get(character.atSpot) : undefined;
  if (spot) character.placeAtTile(spot.tx, spot.ty);
  leaveSpot(character);
}

/** Step `switch`: the light is already as the step wanted it (dated long ago). */
function finishSwitch(sim: Sim, character: Character, step: Extract<Step, { t: 'switch' }>, now: number): void {
  const room = sim.rooms.get(step.room);
  if (room && (!step.onlyIfLast || isLastInRoom(room.id, character.id, sim.chars.values()))) room.setLight(step.on, now - SETTLED_AGO_MS);
}

/** Step `stall`: standing in front of the stall. */
function finishStall(sim: Sim, character: Character, step: Extract<Step, { t: 'stall' }>): void {
  const spot = sim.spots.get(step.spot);
  if (spot) character.placeAtTile(spot.tx, spot.ty);
}

/** Step `elevOut`: standing in front of the elevator. */
function finishElevOut(sim: Sim, character: Character, step: Extract<Step, { t: 'elevOut' }>): void {
  const elevator = sim.elevators[step.elev] ?? sim.elevators[0];
  const spot = sim.spots.get(elevator.spotId);
  if (spot) character.placeAtTile(spot.tx, spot.ty);
}

/** Steps with nothing left to settle. */
function finishNothing(): void {}

/** Step `do`: the side effect happens. */
function finishDo(_sim: Sim, _ch: Character, step: Extract<Step, { t: 'do' }>): void {
  step.fn();
}

/** Steps after which the character is gone (removed, or taken by the elevator). */
function finishGone(_sim: Sim, character: Character): void {
  character.gone = true;
}

const STEP_FINISHERS: StepFinishers = {
  go: finishGo,
  enter: finishEnter,
  exit: finishExit,
  act: finishNothing,
  until: finishNothing,
  gather: finishNothing,
  switch: finishSwitch,
  stall: finishStall,
  elevOut: finishElevOut,
  elevIn: finishGone,
  do: finishDo,
  remove: finishGone,
};

/** Finishes a step instantly. */
export function finishStep(sim: Sim, character: Character, step: Step, now: number): void {
  (STEP_FINISHERS[step.t] as (sim: Sim, character: Character, step: Step, now: number) => void)(sim, character, step, now);
}

/** Runs the character's whole queue to its end (bounded). */
function finishQueue(sim: Sim, character: Character, now: number): void {
  for (let guard = 0; guard < MAX_STEPS_PER_CHARACTER && !character.gone; guard++) {
    if (!character.step) character.step = character.queue.shift() ?? null;
    if (!character.step) break;
    finishStep(sim, character, character.step, now);
    character.step = null;
  }
}

/** Seats the character back at its desk (or standing, in a full room). */
function returnToDesk(sim: Sim, character: Character, now: number): void {
  character.reactUntil = 0;
  assignHome(sim, character);
  const home = sim.spots.get(character.homeSpot);
  if (home) {
    snapTo(character, home);
    character.standTile = null;
  } else {
    leaveSpot(character);
    placeOverflow(sim, character);
  }
  releaseTemp(sim, character);
  character.nextOutingAt = now + idleSitMs(character.rng, sim.options().liveliness);
}

/** Settles one character: finishes its plan, drops it if it was leaving, resets its transient state and seats it. */
function settleCharacter(sim: Sim, character: Character, now: number): void {
  finishQueue(sim, character, now);
  character.gathering = null;
  if (character.leaving && !character.gone) character.gone = true;
  if (character.gone) {
    sim.spots.releaseAll(character.id);
    sim.chars.delete(character.id);
    return;
  }
  character.alpha = 1;
  character.inside = false;
  character.arriving = false;
  character.hiddenUntil = 0;
  character.stepT = 0;
  if (BACK_AT_DESK.has(character.mode)) returnToDesk(sim, character, now);
}

/** The visitor finishes what it was doing: reaches the hall or, leaving, goes into the elevator (and the exit happens). */
function settleVisitor(sim: Sim, now: number): void {
  const visitor = sim.visitor;
  if (!visitor) return;
  for (let guard = 0; guard < MAX_STEPS_FOR_VISITOR; guard++) {
    if (!visitor.step) visitor.step = visitor.queue.shift() ?? null;
    if (!visitor.step) break;
    const step = visitor.step;
    visitor.step = null;
    if (step.t === 'elevIn') {
      visitor.inside = true;
      visitor.alpha = 0;
    } else finishStep(sim, visitor, step, now);
  }
  if (visitor.leaving) return;
  visitor.alpha = 1;
  visitor.inside = false;
  visitor.arriving = false;
  visitor.hiddenUntil = 0;
  visitor.setPose('stand');
}

/** Advances everything instantly to the destinations (used when coming back from a hidden tab). */
export function fastForward(sim: Sim, now: number): void {
  sim.now = now;
  for (const room of sim.rooms.values()) settleRoom(room, now);
  updateRooms(sim, now);
  for (const elevator of sim.elevators) elevator.reset();
  sim.machineUntil.clear();
  sim.social.reset(now);
  for (const character of [...sim.chars.values()]) settleCharacter(sim, character, now);
  for (const room of sim.rooms.values()) {
    if (room.present && occupants(sim, room) > 0) room.setLight(true, now - SETTLED_AGO_MS);
    room.switchClaim = null;
  }
  sim.stallBusy.clear();
  settleVisitor(sim, now);
  if (sim.visit) applyVisitLight(sim, now);
}
