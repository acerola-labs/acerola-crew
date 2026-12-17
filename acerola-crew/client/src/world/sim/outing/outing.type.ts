// Types shared by the outing planners.
import type { Persona } from '../../social/persona.module';
import type { Character } from '../character.module';
import type { CarriedItem } from '../temp.module';
import type { Sim } from '../sim.module';
import type { Step } from '../steps.type';

/** What a planner reports: false (nothing planned), true (fully handled) or what to carry home (steps are queued by the caller). */
export type OutingResult = boolean | CarriedItem;

/** Everything a planner needs: the simulation, the character, its steps so far, its rng and its persona. */
export interface OutingContext {
  sim: Sim;
  character: Character;
  now: number;
  steps: Step[];
  rng: () => number;
  persona: Persona;
}
