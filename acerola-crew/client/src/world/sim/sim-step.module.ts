// Runs the step a character is on, one frame at a time: a table maps every kind of step to the function that advances it.
import { FOOT_DX, FOOT_DY, TILE } from '../constants.data';
import type { Character } from './character.module';
import { ENTER_MS } from './sim-constants.data';
import { snapTo } from './sim-placement.module';
import { stepElevIn, stepElevOut, stepStall, stepSwitch } from './sim-step-site.module';
import type { StepContext } from './sim-step.type';
import { stepGo } from './sim-walk.module';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** Advances one kind of step for one frame; true when the step is over. */
type StepRunner<K extends Step['t']> = (ctx: StepContext, step: Extract<Step, { t: K }>) => boolean;

/** Runners of every kind of step: the compiler rejects a kind that is missing. */
type StepRunners = { [K in Step['t']]: StepRunner<K> };

/** Progress (0..1) of the short slide into/out of a spot. */
function slideProgress({ character, delta }: StepContext): number {
  return Math.min(1, (character.stepT + delta * 1000) / ENTER_MS);
}

/** Slides the character from where the step began toward `target` by the given progress. */
function slideTo(character: Character, target: { x: number; y: number }, progress: number): void {
  const from = character.enterFrom ?? { x: character.x, y: character.y };
  character.x = from.x + (target.x - from.x) * progress;
  character.y = from.y + (target.y - from.y) * progress;
}

/** Slides into a seat or use point and snaps onto it. */
function stepEnter(ctx: StepContext, step: Extract<Step, { t: 'enter' }>): boolean {
  const { sim, character, first } = ctx;
  const spot = sim.spots.get(step.spot);
  if (!spot) return true;
  if (first) {
    character.enterFrom = { x: character.x, y: character.y };
    if (spot.seated) character.sortY = spot.sortY ?? null;
  }
  const progress = slideProgress(ctx);
  slideTo(character, spot, progress);
  if (progress < 1) return false;
  snapTo(character, spot);
  character.setPose(spot.seated ? 'sit' : 'stand', character.held);
  return true;
}

/** Forgets the spot the character was at (it no longer exists). */
function forgetSpot(character: Character): void {
  character.atSpot = null;
  character.seated = false;
  character.sortY = null;
}

/** Slides out of the current spot back to its approach tile. */
function stepExit(ctx: StepContext): boolean {
  const { sim, character, first } = ctx;
  if (!character.atSpot) return true;
  const spot = sim.spots.get(character.atSpot);
  if (!spot) {
    forgetSpot(character);
    return true;
  }
  if (first) character.enterFrom = { x: character.x, y: character.y };
  const progress = slideProgress(ctx);
  slideTo(character, { x: spot.tx * TILE + FOOT_DX, y: spot.ty * TILE + FOOT_DY }, progress);
  character.seated = false;
  character.setPose('stand', character.held);
  if (progress < 1) return false;
  character.atSpot = null;
  character.sortY = null;
  character.tx = spot.tx;
  character.ty = spot.ty;
  return true;
}

/** Holds a pose for the step's time. */
function stepAct({ sim, character, now, first }: StepContext, step: Extract<Step, { t: 'act' }>): boolean {
  if (first) {
    if (step.dir) character.dir = step.dir;
    if (step.icon) character.setIcon(step.icon, step.ms, now);
    if (step.machine) sim.machineUntil.set(step.machine, now + step.ms);
  }
  character.setPose(step.pose, step.held ?? 'none');
  return character.stepT >= step.ms;
}

/** Waits (in a pose) for a condition, between the step's minimum and maximum time. */
function stepUntil({ character, first }: StepContext, step: Extract<Step, { t: 'until' }>): boolean {
  if (first && step.dir) character.dir = step.dir;
  character.setPose(step.pose ?? (character.seated ? 'sit' : 'stand'), step.held ?? character.held);
  if (character.stepT >= step.maxMs) return true;
  return character.stepT >= step.minMs && step.cond();
}

/** Takes part in a gathering; the social director drives the pose. */
function stepGather({ sim, character, now }: StepContext, step: Extract<Step, { t: 'gather' }>): boolean {
  return sim.social.stepGather(character, step.g, now);
}

/** Runs the side effect. */
function stepDo(_ctx: StepContext, step: Extract<Step, { t: 'do' }>): boolean {
  step.fn();
  return true;
}

/** Removes the character from the world. */
function stepRemove({ character }: StepContext): boolean {
  character.gone = true;
  return true;
}

const STEP_RUNNERS: StepRunners = {
  go: stepGo,
  enter: stepEnter,
  exit: stepExit,
  act: stepAct,
  until: stepUntil,
  elevOut: stepElevOut,
  elevIn: stepElevIn,
  stall: stepStall,
  switch: stepSwitch,
  gather: stepGather,
  do: stepDo,
  remove: stepRemove,
};

/** Runs a step for one frame; true when it is over. */
export function runStep(sim: Sim, character: Character, step: Step, frame: { delta: number; now: number }): boolean {
  const first = !character.stepStarted;
  character.stepStarted = true;
  const ctx: StepContext = { sim, character, delta: frame.delta, now: frame.now, first };
  return (STEP_RUNNERS[step.t] as (ctx: StepContext, step: Step) => boolean)(ctx, step);
}
