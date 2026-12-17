// Sending a member to the gathering: the queue of steps that takes a character to their place (after a stop at the coffee machine
// or the water cooler, for the pantry chat) and back to the desk when the gathering is over.
import type { HeldItem } from '../../../art/api.type';
import type { SpotDef } from '../../layout/types.type';
import type { Character } from '../../sim/character.module';
import type { Step } from '../../sim/steps.type';
import type { Gathering, Member } from './gathering.module';
import { hasTrait, personaFor } from '../persona.module';
import type { SocialStage } from '../stage.module';

/** Who goes where. */
export interface Dispatch {
  gathering: Gathering;
  member: Member;
  char: Character;
  now: number;
}

/** Chance of preferring coffee over water for the stop (when not a caffeine addict). */
const COFFEE_CHANCE = 0.65;
/** Chance of actually making the stop when there is a free machine. */
const STOP_CHANCE = 0.8;
const COFFEE_MS = 1_500;
const WATER_MS = 900;

/** The free coffee machine or water cooler: the one the character fancies first, else the other. */
function findDrinkSpot(sim: SocialStage['sim'], char: Character): SpotDef | null {
  const preferred = hasTrait(personaFor(char.info.seed), 'cafeina') || char.rng() < COFFEE_CHANCE ? 'coffee' : 'water';
  const other = preferred === 'coffee' ? 'water' : 'coffee';
  return sim.spots.findFree(preferred, { by: char.id, rng: char.rng }) ?? sim.spots.findFree(other, { by: char.id, rng: char.rng });
}

/** The steps of a drink: walk to the machine, use it, give the spot back. */
function drinkSteps(sim: SocialStage['sim'], char: Character, stop: SpotDef): Step[] {
  const coffee = stop.kind === 'coffee';
  return [
    { t: 'go', tx: stop.tx, ty: stop.ty, fx: stop.x, fy: stop.y, dir: stop.dir },
    {
      t: 'act',
      pose: 'use',
      ms: coffee ? COFFEE_MS : WATER_MS,
      machine: coffee ? stop.furnitureId : undefined,
      icon: coffee ? 'coffee' : undefined,
    },
    { t: 'do', fn: () => sim.spots.release(stop.id, char.id) },
  ];
}

/** Passes by the coffee machine (or the water cooler) before sitting down for the chat; null when it does not stop. */
function drinkStop({
  stage,
  member,
  char,
}: {
  stage: SocialStage;
  member: Member;
  char: Character;
}): { steps: Step[]; held: HeldItem } | null {
  const sim = stage.sim;
  const stop = findDrinkSpot(sim, char);
  if (!stop || !(char.rng() < STOP_CHANCE) || !sim.reserveTemp(char, stop)) return null;
  member.carry = stop.kind === 'coffee' ? 'coffee' : 'water';
  return { steps: drinkSteps(sim, char, stop), held: member.carry };
}

/** The walk to the member's place: sit in a seat, go to the spot, or stand on the tile. */
function walkToPlace(stage: SocialStage, member: Member, held: HeldItem): Step[] {
  const spot = member.spot ? stage.sim.spots.get(member.spot) : undefined;
  if (spot?.seated)
    return [
      { t: 'go', tx: spot.tx, ty: spot.ty, held },
      { t: 'enter', spot: spot.id },
    ];
  if (spot) return [{ t: 'go', tx: spot.tx, ty: spot.ty, fx: spot.x, fy: spot.y, dir: spot.dir, held }];
  if (member.tile) return [{ t: 'go', tx: member.tile.x, ty: member.tile.y, dir: member.tile.dir, held }];
  return [];
}

/** Puts the character on the way to their place in the gathering (and back to the desk at the end). */
export function dispatchMember(stage: SocialStage, { gathering, member, char, now }: Dispatch): void {
  char.gathering = gathering;
  char.nextSocialAt = 0;
  if (char.icon === 'zzz') char.setIcon(null, 0, now);
  const steps: Step[] = [];
  if (char.atSpot) steps.push({ t: 'exit' });
  const stop = gathering.kind === 'kitchen' ? drinkStop({ stage, member, char }) : null;
  if (stop) steps.push(...stop.steps);
  steps.push(...walkToPlace(stage, member, stop?.held ?? 'none'));
  steps.push({ t: 'gather', g: gathering }, { t: 'exit' }, { t: 'do', fn: () => char.gathering === gathering && (char.gathering = null) });
  char.queue.push(...steps);
  stage.sim.pushHome(char, member.carry);
}
