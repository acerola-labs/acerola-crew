// Character personalities: PURE, deterministic functions (same seed = same person in any browser). Each agent has 2 or 3 traits,
// which change what it prefers to do when idle, who it hangs out with and what it says; pairs of agents may be friends or rivals.
import { mulberry32 } from '../../../../shared/hash.util';
import { IDLE_WEIGHTS, type IdleActivity } from '../sim/behavior.module';
import { tr } from '../../../../shared/i18n.module';
import { TRAIT_IDS, traitsClash, type TraitId } from '../../../../shared/traits.module';

// The ids, labels and clashing pairs live in shared/traits.ts (the same ones as the Crew World player); re-exported here for
// everyone who already imported them from this module.
export { TRAIT_IDS, TRAITS, type Trait, type TraitId } from '../../../../shared/traits.module';

/** Catchphrases: each character has one (it shows up now and then in what they say). */
export const CATCHPHRASES = [
  tr('Bora!'),
  tr('Partiu!'),
  tr('Tá pago!'),
  tr('É hoje!'),
  tr('Simbora!'),
  tr('Bora codar!'),
  tr('Deu bom!'),
  tr('Que isso!'),
  tr('Show de bola!'),
  tr('Tamo junto!'),
  tr('Sem estresse.'),
  tr('Vai dar certo!'),
] as const;

/** Who a character is: its traits and the numbers that follow from them. */
export interface Persona {
  traits: TraitId[];
  /** 0..1: eagerness to join gatherings (shyness pulls it down; gossip and jokes pull it up). */
  sociability: number;
  /** 0..1: luck/skill at games (games and sports pull it up). */
  skill: number;
  catchphrase: string;
}

/** Chance that a persona gets two traits instead of three. */
const TWO_TRAITS_CHANCE = 0.55;
/** Draws allowed while looking for compatible traits (a clash or a repeat spends one). */
const MAX_TRAIT_DRAWS = 40;
/** The persona cache is emptied when it grows past this. */
const PERSONA_CACHE_LIMIT = 500;
/** Sociability and skill never leave this range. */
const MIN_RATING = 0.05;
const MAX_RATING = 0.95;

/** How much each trait moves sociability. */
const SOCIABILITY_SHIFT: Partial<Record<TraitId, number>> = { timidez: -0.3, fofoca: 0.2, piadas: 0.12 };
/** How much each trait moves skill. */
const SKILL_SHIFT: Partial<Record<TraitId, number>> = { games: 0.2, esporte: 0.15, sonecas: -0.1 };

/** 32-bit mixing (nearby seeds become very different sequences). */
function mix(seed: number): number {
  let hash = (seed ^ 0x5bd1e995) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return (hash ^ (hash >>> 15)) >>> 0;
}

const cache = new Map<number, Persona>();

function clampRating(value: number): number {
  return Math.max(MIN_RATING, Math.min(MAX_RATING, value));
}

/** Draws 2 or 3 traits that neither repeat nor clash. */
function drawTraits(rng: () => number): TraitId[] {
  const count = rng() < TWO_TRAITS_CHANCE ? 2 : 3;
  const traits: TraitId[] = [];
  for (let draw = 0; traits.length < count && draw < MAX_TRAIT_DRAWS; draw++) {
    const trait = TRAIT_IDS[Math.floor(rng() * TRAIT_IDS.length) % TRAIT_IDS.length];
    if (traits.includes(trait) || traits.some((other) => traitsClash(other, trait))) continue;
    traits.push(trait);
  }
  return traits;
}

/** `base` moved by the shift of every trait the persona has (added in the table's order). */
function shiftedBy(base: number, traits: readonly TraitId[], shifts: Partial<Record<TraitId, number>>): number {
  let value = base;
  for (const [trait, delta] of Object.entries(shifts) as [TraitId, number][]) if (traits.includes(trait)) value += delta;
  return value;
}

/** Personality of the agent with this seed (2 or 3 traits without conflicts). */
export function personaFor(seed: number): Persona {
  const hit = cache.get(seed);
  if (hit) return hit;
  const rng = mulberry32(mix(seed));
  const traits = drawTraits(rng);
  const sociability = shiftedBy(0.45 + rng() * 0.3, traits, SOCIABILITY_SHIFT);
  const skill = shiftedBy(0.3 + rng() * 0.4, traits, SKILL_SHIFT);
  const catchphrase = CATCHPHRASES[Math.floor(rng() * CATCHPHRASES.length) % CATCHPHRASES.length];
  const persona: Persona = { traits, sociability: clampRating(sociability), skill: clampRating(skill), catchphrase };
  if (cache.size > PERSONA_CACHE_LIMIT) cache.clear();
  cache.set(seed, persona);
  return persona;
}

/** Whether the persona has the trait. */
export function hasTrait(persona: Persona, trait: TraitId): boolean {
  return persona.traits.includes(trait);
}

/** The tie between two agents: friendship or rivalry. */
export type Bond = 'amizade' | 'rivalidade';

const BASE_RIVALRY = 0.12;
const BASE_FRIENDSHIP = 0.22;
/** Both sides competitive pulls toward rivalry. */
const COMPETITIVE_RIVALRY_BONUS = 0.18;
/** Gossip or jokes on either side pull toward friendship. */
const SOCIABLE_FRIENDSHIP_BONUS = 0.08;

/** The odds of a rivalry and of a friendship for a pair of personas. */
function bondOdds(first: Persona, second: Persona): { rivalry: number; friendship: number } {
  const bothCompetitive = hasTrait(first, 'competicao') && hasTrait(second, 'competicao');
  const anySociable = [first, second].some((persona) => hasTrait(persona, 'fofoca') || hasTrait(persona, 'piadas'));
  return {
    rivalry: BASE_RIVALRY + (bothCompetitive ? COMPETITIVE_RIVALRY_BONUS : 0),
    friendship: BASE_FRIENDSHIP + (anySociable ? SOCIABLE_FRIENDSHIP_BONUS : 0),
  };
}

/**
 * Tie between two agents (symmetric): ~22% friendship, ~12% rivalry, the rest just colleagues.
 * Competition on both sides pulls toward rivalry; gossip/jokes toward friendship.
 */
export function bondBetween(seedA: number, seedB: number): Bond | null {
  if (seedA === seedB) return null;
  const lower = Math.min(seedA >>> 0, seedB >>> 0);
  const higher = Math.max(seedA >>> 0, seedB >>> 0);
  const roll = mulberry32(mix(lower ^ Math.imul(higher, 0x9e3779b1)))();
  const { rivalry, friendship } = bondOdds(personaFor(seedA), personaFor(seedB));
  if (roll < rivalry) return 'rivalidade';
  if (roll < rivalry + friendship) return 'amizade';
  return null;
}

/** How much each trait multiplies the wish for each solo outing. */
const SOLO_MULTIPLIER: Partial<Record<TraitId, Partial<Record<IdleActivity, number>>>> = {
  cafeina: { coffee: 3 },
  vaidade: { mirror: 5, bathroom: 1.3 },
  leitura: { shelf: 3, phone: 1.6, window: 1.2 },
  sonecas: { lounge: 2.5 },
  esporte: { stretch: 2.5, water: 1.5 },
  calma: { window: 2.5, stretch: 1.5 },
  games: { arcade: 3, phone: 1.4 },
  timidez: { window: 1.5, shelf: 1.5, phone: 1.5 },
  fofoca: { coffee: 1.4, phone: 1.4 },
  series: { phone: 1.5, lounge: 1.3 },
  economia: { snack: 0.4, water: 1.6 },
};

/** Weights of the solo outings for this personality. */
export function soloWeights(persona: Persona): Record<IdleActivity, number> {
  const weights = { ...IDLE_WEIGHTS };
  for (const trait of persona.traits) {
    for (const [activity, factor] of Object.entries(SOLO_MULTIPLIER[trait] ?? {})) weights[activity as IdleActivity] *= factor as number;
  }
  return weights;
}
