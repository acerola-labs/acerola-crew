// The context handed to every step runner of the simulation.
import type { Character } from './character.module';
import type { Sim } from './sim.module';

/** What a step runner needs for one frame: the simulation, the character, the frame delta (s), the clock (ms) and whether it is the first frame of the step. */
export interface StepContext {
  sim: Sim;
  character: Character;
  /** Frame delta in seconds. */
  delta: number;
  /** Simulated clock in ms. */
  now: number;
  /** True on the first frame the step runs. */
  first: boolean;
}
