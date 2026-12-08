// Outings of an idle character: what it can do on its own (coffee, water, bathroom, lounge, window, shelf, arcade, snack, phone,
// stretch) and the steps of each one. Gatherings with company are planned by the social director.
import type { SpotKind } from '../layout/types.type';
import { hasTrait, personaFor, soloWeights, type Persona } from '../social/persona.module';
import { pickIdleActivity, type IdleActivity } from './behavior.module';
import type { Character } from './character.module';
import { LOUNGE_SEATS, PHONE_SEATS } from './sim-constants.data';
import { between } from './sim-math.util';
import { planBathroom, planCoffee, planSnack, planWater } from './sim-outing-food.module';
import { visitSeat, visitSpot } from './sim-outing-kit.module';
import type { OutingContext, OutingResult } from './sim-outing.type';
import { randomFree } from './sim-placement.module';
import { pushHome, scheduleNextOuting } from './sim-temp.module';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** Chance of looking for company before a solo activity: base and weight of the sociability trait. */
const COMPANY_BASE = 0.45;
const COMPANY_WEIGHT = 0.4;
/** Chance of a nap in the lounge, for a napper and for everybody else. */
const NAP_CHANCE_NAPPER = 0.7;
const NAP_CHANCE_DEFAULT = 0.25;
/** Chance of music playing in a plain lounge rest. */
const MUSIC_CHANCE = 0.3;
/** Chance of checking the kanban whiteboard instead of the window. */
const WHITEBOARD_CHANCE = 0.35;
/** Chance of an idea icon at the window and of a star at the arcade. */
const IDEA_CHANCE = 0.3;
const ARCADE_STAR_CHANCE = 0.4;
const LOUNGE_NAP_SIT_MS = { min: 3000, max: 6000 };
const LOUNGE_NAP_MS = { min: 8000, max: 16000 };
const LOUNGE_SIT_MS = { min: 9000, max: 22000 };
const PHONE_MS = { min: 8000, max: 18000 };
const WINDOW_MS = { min: 5000, max: 10000 };
const SHELF_MS = { min: 5000, max: 9000 };
const ARCADE_MS = { min: 6000, max: 12000 };
const STRETCH_MS = 2600;

/** Which solo activities are possible right now (the order of the keys is the order of evaluation: some draw from the rng). */
function soloAvailability(sim: Sim, character: Character): Partial<Record<IdleActivity, boolean>> {
  const free = (kind: SpotKind): boolean => !!sim.spots.findFree(kind, { by: character.id });
  return {
    coffee: free('coffee'),
    water: free('water'),
    bathroom: free('stall'),
    lounge: LOUNGE_SEATS.some((kind) => free(kind)),
    // games and chats are gatherings (social/): here only what is done alone
    pingpong: false,
    talk: false,
    window: free('window'),
    shelf: free('shelf'),
    arcade: free('arcade'),
    snack: free('snack'),
    stretch: true,
    mirror: !!sim.social.plan('mirror', 1, character),
    phone: !!randomFree(sim, PHONE_SEATS, character),
  };
}

/** Sits on a sofa/armchair/beanbag: a nap for nappers, a rest (maybe with music) for everybody else. */
function planLounge(ctx: OutingContext): OutingResult {
  const { sim, character, rng, persona } = ctx;
  const napChance = hasTrait(persona, 'sonecas') ? NAP_CHANCE_NAPPER : NAP_CHANCE_DEFAULT;
  const seat = randomFree(sim, LOUNGE_SEATS, character);
  const visited = visitSeat(ctx, seat, () =>
    rng() < napChance
      ? [
          { t: 'act', pose: 'sit', ms: between(rng, LOUNGE_NAP_SIT_MS.min, LOUNGE_NAP_SIT_MS.max) },
          { t: 'act', pose: 'sleep', ms: between(rng, LOUNGE_NAP_MS.min, LOUNGE_NAP_MS.max), icon: 'zzz' },
        ]
      : [
          {
            t: 'act',
            pose: 'sit',
            ms: between(rng, LOUNGE_SIT_MS.min, LOUNGE_SIT_MS.max),
            icon: rng() < MUSIC_CHANCE ? 'music' : undefined,
          },
        ],
  );
  return visited ? 'none' : false;
}

/** Sits on a beanbag/sofa/bench and scrolls on the phone. */
function planPhone(ctx: OutingContext): OutingResult {
  const { sim, character, rng } = ctx;
  const seat = randomFree(sim, PHONE_SEATS, character);
  const visited = visitSeat(ctx, seat, () => [{ t: 'act', pose: 'read', held: 'phone', ms: between(rng, PHONE_MS.min, PHONE_MS.max) }]);
  return visited ? 'none' : false;
}

/** Looks out of the window, or checks the kanban board of the own room. */
function planWindow(ctx: OutingContext): OutingResult {
  const { sim, character, rng } = ctx;
  const board =
    rng() < WHITEBOARD_CHANCE
      ? sim.spots.findFree('whiteboard', { by: character.id, filter: (spot) => spot.areaId === character.roomId })
      : null;
  const spot = board ?? sim.spots.findFree('window', { by: character.id, rng });
  const visited = visitSpot(ctx, spot, () => [
    {
      t: 'act',
      pose: board ? 'read' : 'stand',
      held: board ? 'papers' : 'none',
      ms: between(rng, WINDOW_MS.min, WINDOW_MS.max),
      icon: rng() < IDEA_CHANCE ? 'idea' : undefined,
    },
  ]);
  return visited ? 'none' : false;
}

/** Reads a book at the shelf. */
function planShelf(ctx: OutingContext): OutingResult {
  const { sim, character, rng } = ctx;
  const spot = sim.spots.findFree('shelf', { by: character.id, rng });
  const visited = visitSpot(ctx, spot, () => [{ t: 'act', pose: 'read', held: 'book', ms: between(rng, SHELF_MS.min, SHELF_MS.max) }]);
  return visited ? 'none' : false;
}

/** Plays the arcade machine. */
function planArcade(ctx: OutingContext): OutingResult {
  const { sim, character, rng } = ctx;
  const spot = sim.spots.findFree('arcade', { by: character.id, rng });
  const visited = visitSpot(ctx, spot, () => [
    { t: 'act', pose: 'use', ms: between(rng, ARCADE_MS.min, ARCADE_MS.max), icon: rng() < ARCADE_STAR_CHANCE ? 'star' : undefined },
  ]);
  return visited ? 'none' : false;
}

/** Stands up to stretch next to the desk and sits back down. */
function planStretch(ctx: OutingContext): OutingResult {
  const { sim, character } = ctx;
  const home = character.homeSpot;
  if (!home) return false;
  ctx.steps.push(
    { t: 'exit' },
    { t: 'act', pose: 'stretch', ms: STRETCH_MS },
    { t: 'enter', spot: home },
    { t: 'do', fn: () => scheduleNextOuting(sim, character) },
  );
  character.queue.push(...ctx.steps);
  return true;
}

/** Starts a gathering with company (table tennis, chat). */
function planGathering(ctx: OutingContext): OutingResult {
  return ctx.sim.social.tryInitiate(ctx.character, ctx.now, false);
}

/** The mirror gag, alone. */
function planMirror(ctx: OutingContext): OutingResult {
  return ctx.sim.social.startSolo('mirror', ctx.character, ctx.now);
}

/** Planner of each idle activity. */
const OUTING_PLANNERS: Record<IdleActivity, (ctx: OutingContext) => OutingResult> = {
  coffee: planCoffee,
  water: planWater,
  bathroom: planBathroom,
  lounge: planLounge,
  pingpong: planGathering,
  talk: planGathering,
  mirror: planMirror,
  phone: planPhone,
  window: planWindow,
  shelf: planShelf,
  arcade: planArcade,
  snack: planSnack,
  stretch: planStretch,
};

/** Plans an outing: first company (if there is any and the persona wants it), then a solo activity. */
export function planOuting(sim: Sim, character: Character, now: number): boolean {
  const rng = character.rng;
  const persona = personaFor(character.info.seed);
  // idle colleagues around: the wish is for company (the persona doses it) — TV, game, chat, bet...
  if (
    sim.social.hasCompany(character, now) &&
    rng() < COMPANY_BASE + persona.sociability * COMPANY_WEIGHT &&
    sim.social.tryInitiate(character, now, false)
  )
    return true;
  const what = pickIdleActivity(rng, soloAvailability(sim, character), soloWeights(persona));
  if (!what) return false;
  const ctx: OutingContext = { sim, character, now, steps: [], rng, persona };
  const result = OUTING_PLANNERS[what](ctx);
  if (typeof result === 'boolean') return result;
  character.queue.push(...ctx.steps);
  pushHome(sim, character, result);
  return true;
}
