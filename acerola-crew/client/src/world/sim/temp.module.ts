// Temporary spot reservations and the small queue helpers every planner shares (leave the seat, schedule the next outing, go home).
import type { HeldItem } from '../../art/api.type';
import type { SpotDef } from '../layout/types.type';
import { idleSitMs } from './behavior.module';
import type { Character } from './character.module';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** What a character carries back to the desk after an outing. */
export type CarriedItem = Extract<HeldItem, 'none' | 'coffee' | 'water'>;

/** Releases the spots reserved for an outing (never the home desk). */
export function releaseTemp(sim: Sim, character: Character): void {
  for (const id of character.tempSpots) if (id !== character.homeSpot) sim.spots.release(id, character.id);
  character.tempSpots.length = 0;
}

/** Reserves a spot for an outing; false when somebody else already holds it. */
export function reserveTemp(sim: Sim, character: Character, spot: SpotDef): boolean {
  if (!sim.spots.reserve(spot.id, character.id)) return false;
  character.tempSpots.push(spot.id);
  return true;
}

/** Stand up / leave the current spot before walking. */
export function pushLeave(character: Character, steps: Step[]): void {
  if (character.atSpot) steps.push({ t: 'exit' });
}

/** Schedules the next outing a random "sitting time" after the current simulated instant. */
export function scheduleNextOuting(sim: Sim, character: Character): void {
  character.nextOutingAt = sim.now + idleSitMs(character.rng, sim.options().liveliness);
}

/** Goes back to the desk at the end of an outing. */
export function pushHome(sim: Sim, character: Character, held: CarriedItem): void {
  const home = sim.spots.get(character.homeSpot);
  character.queue.push({ t: 'do', fn: () => releaseTemp(sim, character) });
  if (!home) return;
  character.queue.push({ t: 'go', tx: home.tx, ty: home.ty, held }, { t: 'enter', spot: home.id });
  character.queue.push({ t: 'do', fn: () => scheduleNextOuting(sim, character) });
}
