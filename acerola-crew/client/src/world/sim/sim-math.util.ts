// Small pure helpers shared by the simulation modules.
import type { Character } from './character.module';

/** A tile coordinate. */
export interface TilePos {
  x: number;
  y: number;
}

/** A random number between `low` and `high`, drawn from `rng` (consumes exactly one draw). */
export function between(rng: () => number, low: number, high: number): number {
  return low + rng() * (high - low);
}

/** All the steps of a character that are still to run: the current one first, then the queue. */
export function pendingSteps(character: Character): Character['queue'] {
  return character.step ? [character.step, ...character.queue] : character.queue;
}
