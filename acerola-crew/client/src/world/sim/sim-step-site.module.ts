// Steps tied to a place of the building: arriving from and leaving through the elevator, the bathroom stall and the light switch.
import { FOOT_DX, FOOT_DY, TILE, WALK_SPEED } from '../constants.data';
import type { SpotDef } from '../layout/types.type';
import { isLastInRoom } from './behavior.module';
import type { Character } from './character.module';
import type { Elevator } from './elevator.module';
import { SWITCH_DONE_MS, SWITCH_PRESS_MS } from './sim-constants.data';
import type { TilePos } from './sim-math.util';
import type { StepContext } from './sim-step.type';
import type { Step } from './steps.type';

/** Steps handled here. */
type ElevOutStep = Extract<Step, { t: 'elevOut' }>;
type ElevInStep = Extract<Step, { t: 'elevIn' }>;
type StallStep = Extract<Step, { t: 'stall' }>;
type SwitchStep = Extract<Step, { t: 'switch' }>;

/** A phase of a multi-phase step: runs one frame and returns true when the whole step is over. */
type ElevatorPhase<S> = (ctx: StepContext, step: S, elevator: Elevator, spot: SpotDef) => boolean;
type StallPhase = (ctx: StepContext, step: StallStep, spot: SpotDef) => boolean;

/** Vertical offset (px) of a character standing inside the elevator relative to the elevator spot. */
const INSIDE_LIFT = 6;
/** The door must be at least this open (states 0..4) before somebody appears or steps out. */
const DOOR_OPEN_ENOUGH = 2.5;
/** Fade speeds (alpha per second): appearing in the elevator, vanishing into it, and in/out of the stall. */
const APPEAR_FADE_SPEED = 5;
const VANISH_FADE_SPEED = 3.5;
const STALL_FADE_SPEED = 4;
/** Walking pace inside the bathroom relative to the normal walk. */
const STALL_WALK_FACTOR = 0.8;

/** The tile the character stands on in front of a spot (foot position, px). */
function approachPoint(spot: SpotDef): TilePos {
  return { x: spot.tx * TILE + FOOT_DX, y: spot.ty * TILE + FOOT_DY };
}

/** Moves toward `goal` by at most `distance` px; true (and snapped to the goal) when it was reached. */
function approach(character: Character, goal: TilePos, distance: number): boolean {
  const dx = goal.x - character.x;
  const dy = goal.y - character.y;
  const remaining = Math.hypot(dx, dy);
  if (remaining <= distance) {
    character.x = goal.x;
    character.y = goal.y;
    return true;
  }
  character.x += (dx / remaining) * distance;
  character.y += (dy / remaining) * distance;
  return false;
}

/** The phase handler of a step; any phase beyond the table runs the last one. */
function phaseOf<T>(handlers: readonly T[], phase: number): T {
  return handlers[phase] ?? handlers[handlers.length - 1];
}

/** Elevator out, phase 0: hidden until the arrival time, then asks for the elevator. */
function elevOutWait({ character, now }: StepContext, step: ElevOutStep, elevator: Elevator): boolean {
  character.alpha = 0;
  character.setPose('stand');
  if (now >= character.hiddenUntil) {
    elevator.request(character.id);
    step.phase = 1;
  }
  return false;
}

/** Elevator out, phase 1: inside the elevator, fades in once the door is open enough. */
function elevOutAppear({ character, delta }: StepContext, step: ElevOutStep, elevator: Elevator, spot: SpotDef): boolean {
  character.x = spot.x;
  character.y = spot.y - INSIDE_LIFT;
  if (elevator.door >= DOOR_OPEN_ENOUGH) {
    character.inside = false;
    character.alpha = Math.min(1, character.alpha + delta * APPEAR_FADE_SPEED);
    if (character.alpha >= 1 && elevator.isOpen) step.phase = 2;
  }
  return false;
}

/** Elevator out, phase 2: steps out to the tile in front of the elevator. */
function elevOutWalk({ character, delta, now }: StepContext, _step: ElevOutStep, elevator: Elevator, spot: SpotDef): boolean {
  character.alpha = 1;
  if (!approach(character, approachPoint(spot), WALK_SPEED * delta)) {
    character.setPose('walk');
    return false;
  }
  character.tx = spot.tx;
  character.ty = spot.ty;
  elevator.release(character.id, now);
  character.setPose('stand');
  return true;
}

const ELEV_OUT_PHASES: readonly ElevatorPhase<ElevOutStep>[] = [elevOutWait, elevOutAppear, elevOutWalk];

/** The elevator of a step (the first one if the index is stale) and the spot in front of it. */
function elevatorOf(ctx: StepContext, index: number): { elevator: Elevator; spot: SpotDef } {
  const elevator = ctx.sim.elevators[index] ?? ctx.sim.elevators[0];
  return { elevator, spot: ctx.sim.spots.get(elevator.spotId)! };
}

/** Appears inside the elevator and walks out to the front tile. */
export function stepElevOut(ctx: StepContext, step: ElevOutStep): boolean {
  const { elevator, spot } = elevatorOf(ctx, step.elev);
  ctx.character.dir = 'down';
  return phaseOf(ELEV_OUT_PHASES, step.phase)(ctx, step, elevator, spot);
}

/** Elevator in, phase 0: faces the elevator and asks for it; moves on when the door is open. */
function elevInCall({ character }: StepContext, step: ElevInStep, elevator: Elevator): boolean {
  character.dir = 'up';
  character.setPose('stand');
  elevator.request(character.id);
  if (elevator.isOpen) step.phase = 1;
  return false;
}

/** Elevator in, phase 1: walks into the elevator cabin. */
function elevInEnter({ character, delta }: StepContext, step: ElevInStep, _elevator: Elevator, spot: SpotDef): boolean {
  character.dir = 'up';
  if (approach(character, { x: spot.x, y: spot.y - INSIDE_LIFT }, WALK_SPEED * delta)) {
    step.phase = 2;
    character.dir = 'down';
    character.setPose('stand');
  } else character.setPose('walk');
  return false;
}

/** Elevator in, phase 2: fades out inside the cabin and is done. */
function elevInVanish({ character, delta, now }: StepContext, _step: ElevInStep, elevator: Elevator): boolean {
  character.alpha = Math.max(0, character.alpha - delta * VANISH_FADE_SPEED);
  if (character.alpha > 0) return false;
  character.inside = true;
  elevator.release(character.id, now);
  return true;
}

const ELEV_IN_PHASES: readonly ElevatorPhase<ElevInStep>[] = [elevInCall, elevInEnter, elevInVanish];

/** Walks into the elevator and disappears. */
export function stepElevIn(ctx: StepContext, step: ElevInStep): boolean {
  const { elevator, spot } = elevatorOf(ctx, step.elev);
  return phaseOf(ELEV_IN_PHASES, step.phase)(ctx, step, elevator, spot);
}

/** Stall, phase 0: goes in through the door (walking up), fading out; once hidden the stall is busy. */
function stallEnter({ sim, character, delta, now }: StepContext, step: StallStep, spot: SpotDef): boolean {
  const reached = approach(character, { x: spot.x, y: spot.y }, WALK_SPEED * STALL_WALK_FACTOR * delta);
  character.dir = 'up';
  character.setPose('walk');
  character.alpha = Math.max(0, character.alpha - delta * STALL_FADE_SPEED);
  if (reached && character.alpha <= 0) {
    character.inside = true;
    sim.stallBusy.add(spot.furnitureId ?? spot.id);
    step.phase = 1;
    character.stallUntil = now + step.ms;
  }
  return false;
}

/** Stall, phase 1: inside until the time is up, then comes out. */
function stallInside({ sim, character, now }: StepContext, step: StallStep, spot: SpotDef): boolean {
  if (now >= (character.stallUntil ?? 0)) {
    step.phase = 2;
    sim.stallBusy.delete(spot.furnitureId ?? spot.id);
    character.inside = false;
    character.dir = 'down';
  }
  return false;
}

/** Stall, phase 2: walks out to the tile in front of the stall. */
function stallLeave({ character, delta }: StepContext, _step: StallStep, spot: SpotDef): boolean {
  character.alpha = Math.min(1, character.alpha + delta * STALL_FADE_SPEED);
  character.dir = 'down';
  character.setPose('walk');
  if (!approach(character, approachPoint(spot), WALK_SPEED * STALL_WALK_FACTOR * delta)) return false;
  character.alpha = 1;
  character.tx = spot.tx;
  character.ty = spot.ty;
  character.setPose('stand');
  return true;
}

const STALL_PHASES: readonly StallPhase[] = [stallEnter, stallInside, stallLeave];

/** Uses the bathroom stall: goes in, vanishes, the door closes; then comes out. */
export function stepStall(ctx: StepContext, step: StallStep): boolean {
  const spot = ctx.sim.spots.get(step.spot);
  if (!spot) return true;
  return phaseOf(STALL_PHASES, step.phase)(ctx, step, spot);
}

/** Presses the switch (phase 0) and then waits a moment before stepping away (phase 1). */
export function stepSwitch(ctx: StepContext, step: SwitchStep): boolean {
  const { sim, character, now } = ctx;
  const room = sim.rooms.get(step.room);
  if (!room) return true;
  const switchSpot = room.layout.spots.find((spot) => spot.kind === 'switch');
  if (switchSpot) character.dir = switchSpot.dir;
  character.setPose('use');
  if (step.phase === 0) {
    if (character.stepT >= SWITCH_PRESS_MS) {
      step.phase = 1;
      const stillLast = !step.onlyIfLast || isLastInRoom(room.id, character.id, sim.chars.values());
      if (stillLast && (step.on ? room.present : true)) room.setLight(step.on, now);
    }
    return false;
  }
  if (character.stepT < SWITCH_DONE_MS) return false;
  character.setPose('stand');
  return true;
}
