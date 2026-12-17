// Appearance drawn from a seed (pure: no Node and no DOM), the same for the office and the Crew World.
// - `appearanceFromSeed`: came from client/src/art/character/appearance.ts without changing the result (the client
//   re-exports it from here; a test checks 20 seeds against the output recorded before the move). `look` only biases
//   the styles; nothing is exclusive to a look, except the beard ('m').
// - `flattenAppearance`: what goes up to the World (`WorldAgent.parts`): only the 13 PART_KEYS parts, without
//   `lanyard`, `look` or the seed. In the world the seed is `hash32(random world id)`, never the office one
//   (docs/world/privacidade.md).
import { PART_KEYS, type AppearanceParts } from './appearance.module';
import { mulberry32 } from '../hash.util';
import type { Accessory, FacialHair, Look, SeedAppearance, TopStyle } from './seed.type';
import {
  ACCESSORY_WEIGHTS,
  ACC_COLORS,
  BOTTOMS,
  BOTTOM_WEIGHTS,
  EYES,
  FACIAL_WEIGHTS,
  HAIR_FUN,
  HAIR_NATURAL,
  HAIR_WEIGHTS,
  JACKET_COLORS,
  LANYARDS,
  LIGHT_ACCENTS,
  SHIRT_COLORS,
  SHOES,
  SKINS,
  TIE_COLORS,
  TOP_COLORS,
  TOP_WEIGHTS,
  type Weights,
} from './palette.data';

export type { Accessory, BottomStyle, FacialHair, HairStyle, SeedAppearance, TopStyle } from './seed.type';
export {
  ACC_COLORS,
  BOTTOMS,
  EYES,
  HAIR_FUN,
  HAIR_NATURAL,
  JACKET_COLORS,
  LIGHT_ACCENTS,
  SHIRT_COLORS,
  SHOES,
  SKINS,
  TIE_COLORS,
  TOP_COLORS,
} from './palette.data';

const SCRAMBLE_SALT = 0x9e3779b9;
const FUN_HAIR_CHANCE = 0.08;
const FEMALE_LOOK_CHANCE = 0.5;
const HEADWEAR: readonly Accessory[] = ['cap', 'beanie'];
const BULKY_HAIR_STYLES: readonly string[] = ['afro', 'bun', 'mohawk', 'pigtails'];
const BALD_LOOKING_STYLES: readonly string[] = ['bald', 'buzz'];

/** The draws of one appearance, all consuming the same seeded generator (the order of the calls fixes the result). */
interface Draw {
  chance: (probability: number) => boolean;
  roll: () => number;
  pick: <T>(items: readonly T[]) => T;
  weighted: <T extends string>(weights: Weights<T>) => T;
  weightedPair: (pairs: readonly (readonly [string, number])[]) => string;
}

/** Mixes the seed (consecutive seeds become very different sequences). */
function scramble(seed: number): number {
  let mixed = (seed ^ SCRAMBLE_SALT) >>> 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

/** Builds the draw helpers over one seeded generator. */
function createDraw(seed: number): Draw {
  const roll = mulberry32(scramble(seed));
  const weighted = <T extends string>(weights: Weights<T>): T => {
    const entries = Object.entries(weights) as [T, number][];
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    let remaining = roll() * total;
    for (const [option, weight] of entries) {
      remaining -= weight;
      if (remaining < 0) return option;
    }
    return entries[entries.length - 1][0];
  };
  return {
    roll,
    chance: (probability) => roll() < probability,
    pick: (items) => items[Math.floor(roll() * items.length) % items.length],
    weighted,
    weightedPair: (pairs) => weighted(Object.fromEntries(pairs) as Weights<string>),
  };
}

/** How each top style picks its main and accent colors. */
const TOP_COLORING: Record<TopStyle, (draw: Draw) => [main: string, accent: string]> = {
  shirt_tie: (draw) => [draw.pick(SHIRT_COLORS), draw.pick(TIE_COLORS)],
  jacket: (draw) => [draw.pick(JACKET_COLORS), draw.chance(0.7) ? draw.pick(LIGHT_ACCENTS) : draw.pick(TOP_COLORS)],
  hoodie: (draw) => [draw.pick(TOP_COLORS), draw.chance(0.6) ? draw.pick(LIGHT_ACCENTS) : draw.pick(TOP_COLORS)],
  polo: (draw) => [draw.pick(TOP_COLORS), draw.chance(0.6) ? draw.pick(LIGHT_ACCENTS) : draw.pick(TOP_COLORS)],
  tshirt: (draw) => [draw.pick(TOP_COLORS), draw.pick(TOP_COLORS)],
  sweater: (draw) => [draw.pick(TOP_COLORS), draw.pick(TOP_COLORS)],
  blouse: (draw) => [draw.pick(TOP_COLORS), draw.pick(TOP_COLORS)],
};

/** Draws the top style with its colors; an accent equal to the main color becomes a light accent. */
function drawTop(draw: Draw, look: Look): Pick<SeedAppearance, 'top' | 'topAccent' | 'topStyle'> {
  const topStyle = draw.weighted(TOP_WEIGHTS[look]);
  const [top, accent] = TOP_COLORING[topStyle](draw);
  return { top, topAccent: accent === top ? draw.pick(LIGHT_ACCENTS) : accent, topStyle };
}

/** Caps and beanies do not match voluminous hairstyles; a bow does not match a shaved head. */
function adjustAccessory(accessory: Accessory, hairStyle: string): Accessory {
  if (HEADWEAR.includes(accessory) && BULKY_HAIR_STYLES.includes(hairStyle)) return 'glasses';
  if (accessory === 'bow' && BALD_LOOKING_STYLES.includes(hairStyle)) return 'earrings';
  return accessory;
}

/** The part overrides picked in the editor (an explicit undefined does not erase the drawn part). */
function definedParts(parts: AppearanceParts): AppearanceParts {
  return Object.fromEntries(PART_KEYS.filter((key) => parts[key] !== undefined).map((key) => [key, parts[key]])) as AppearanceParts;
}

/** Options of `appearanceFromSeed`. */
export interface AppearanceFromSeedOptions {
  look?: Look;
  /** Subagent: gets a badge (lanyard). */
  sub?: boolean;
  /** Parts picked in the editor, applied on top of the draw. */
  parts?: AppearanceParts;
}

/** Draws the full appearance of a seed; the order of the draws is fixed (changing it changes every appearance). */
export function appearanceFromSeed(seed: number, opts: AppearanceFromSeedOptions = {}): SeedAppearance {
  const draw = createDraw(seed);
  const lookRoll = draw.roll();
  const look: Look = opts.look ?? (lookRoll < FEMALE_LOOK_CHANCE ? 'f' : 'm');
  const skin = draw.pick(SKINS);
  const hair = draw.chance(FUN_HAIR_CHANCE) ? draw.pick(HAIR_FUN) : draw.weightedPair(HAIR_NATURAL);
  let hairStyle = draw.weighted(HAIR_WEIGHTS[look]);
  const eyes = draw.pick(EYES);
  const topPart = drawTop(draw, look);
  const bottom = draw.weightedPair(BOTTOMS);
  const shoes = draw.weightedPair(SHOES);
  const accessory = adjustAccessory(draw.weighted(ACCESSORY_WEIGHTS[look]), hairStyle);
  const accessoryColor = draw.pick(ACC_COLORS[accessory]);
  const lanyardRoll = draw.roll();
  const facialRoll = draw.weighted(FACIAL_WEIGHTS);
  const facialHair: FacialHair = look === 'm' ? facialRoll : 'none';
  const bottomStyle = draw.weighted(BOTTOM_WEIGHTS[look]);
  // A bald female look is rare and odd: a buzz cut instead.
  if (look === 'f' && hairStyle === 'bald') hairStyle = 'buzz';
  const lanyard = opts.sub ? LANYARDS[Math.floor(lanyardRoll * LANYARDS.length) % LANYARDS.length] : null;
  const drawn: SeedAppearance = {
    skin,
    hair,
    hairStyle,
    eyes,
    ...topPart,
    bottom,
    shoes,
    accessory,
    accessoryColor,
    lanyard,
    look,
    facialHair,
    bottomStyle,
  };
  return opts.parts ? { ...drawn, ...definedParts(opts.parts) } : drawn;
}

/**
 * Flattened appearance for the World: the 13 PART_KEYS parts, in that order, drawn from the seed (with the character's
 * `look`, so styles and beard match the visual hint) and with the editor-picked parts on top. No `lanyard`, `look` or seed.
 */
export function flattenAppearance(seed: number, parts?: AppearanceParts, look?: Look): AppearanceParts {
  const appearance = appearanceFromSeed(seed, { look, parts });
  const out: Record<string, string> = {};
  for (const key of PART_KEYS) {
    const value = appearance[key];
    if (value !== undefined) out[key] = value;
  }
  return out as AppearanceParts;
}
