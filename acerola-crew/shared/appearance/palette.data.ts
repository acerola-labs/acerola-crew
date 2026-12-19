// Palettes and draw weights of the seeded appearance (pure: no Node and no DOM). Changing a value or its position
// changes every appearance drawn from a seed: appearance-flat.golden.test.ts guards it.
import type { Accessory, BottomStyle, FacialHair, HairStyle, Look, TopStyle } from './seed.type';

/** Relative weight of each option in a weighted draw. */
export type Weights<T extends string> = Readonly<Record<T, number>>;

/** The skin tones. */
export const SKINS = ['#ffe2cc', '#f6cfb0', '#eab894', '#d69f78', '#bd8560', '#9a6444', '#7a4a31', '#5a3623'] as const;

/** Natural hair colors with their draw weight. */
export const HAIR_NATURAL: readonly (readonly [string, number])[] = [
  ['#2b2530', 5], // black
  ['#3f2c22', 5], // dark brown
  ['#5f3c28', 4], // brown
  ['#87593a', 2.5], // light brown
  ['#b0703c', 1.2], // copper red
  ['#8e3b2b', 1], // mahogany
  ['#d6ae68', 1.8], // blond
  ['#ebdcb0', 0.7], // platinum
  ['#8f929b', 0.7], // grey
  ['#d9dbe0', 0.5], // white
];
/** Fun (dyed) hair colors. */
export const HAIR_FUN = ['#e47aa8', '#5b8fe0', '#8f6ad8', '#3fb3a0', '#e0584e', '#7cc45a', '#f0a24a'] as const;

/** The eye colors (the dark one appears twice on purpose: it is the most common). */
export const EYES = ['#2b2236', '#2b2236', '#4a2f22', '#5a3b22', '#2f5f9e', '#3c7a52'] as const;

/** General top colors. */
export const TOP_COLORS = [
  '#e2604f',
  '#4a86d8',
  '#4bab72',
  '#efb54a',
  '#8d66cf',
  '#36b0b0',
  '#e47aa8',
  '#3d4352',
  '#f1efe9',
  '#8a96a3',
  '#2f4c7d',
  '#c9713f',
  '#76913f',
  '#e3d3b2',
  '#f29b72',
  '#5bc0de',
  '#b04a5a',
  '#f2d16b',
] as const;
/** Shirt colors (for the shirt-and-tie top). */
export const SHIRT_COLORS = ['#f4f4f0', '#d3e3f4', '#f3d6de', '#dfe3e8', '#e9f1dc', '#fbf0d6'] as const;
/** Tie colors. */
export const TIE_COLORS = ['#c0392b', '#2f4c7d', '#7b2d44', '#2e7d4f', '#d9a42e', '#5b3a8c', '#3d4352'] as const;
/** Jacket colors. */
export const JACKET_COLORS = ['#2f3b55', '#3d4352', '#6b4a35', '#55613b', '#262a33', '#b08a5e', '#7a2f3a', '#4a6a8a'] as const;
/** Light accent colors for the top. */
export const LIGHT_ACCENTS = ['#f4f4f0', '#e8e3d6', '#dfe7ef', '#f6e7c8', '#c9ced6'] as const;
/** Bottom colors with their draw weight. */
export const BOTTOMS = [
  ['#3f5f8c', 5],
  ['#2e3e5e', 4],
  ['#2c2c35', 4],
  ['#b49c72', 2],
  ['#6d7480', 2],
  ['#6e4c38', 1.5],
  ['#5f6845', 1.2],
  ['#2c3655', 2],
  ['#7f9cc4', 1.5],
  ['#e2ded5', 0.5],
  ['#9b3b3b', 0.4],
] as const;
/** Shoe colors with their draw weight. */
export const SHOES = [
  ['#2b2b33', 5],
  ['#6b4630', 3],
  ['#ececec', 3],
  ['#d04848', 1],
  ['#3f63a8', 1],
  ['#b88752', 1.5],
  ['#7d8592', 1],
] as const;
/** The colors each accessory can have. */
export const ACC_COLORS: Record<Accessory, readonly string[]> = {
  none: ['#2b2b33'],
  glasses: ['#2b2b33', '#5a3a28', '#3f63a8', '#b03a3a', '#8a8f99'],
  sunglasses: ['#22232b'],
  headphones: ['#2b2b33', '#f1efe9', '#e2604f', '#4a86d8', '#efb54a', '#36b0b0'],
  cap: ['#e2604f', '#4a86d8', '#2b2b33', '#4bab72', '#efb54a', '#f1efe9', '#2f4c7d'],
  beanie: ['#e2604f', '#efb54a', '#4bab72', '#8d66cf', '#3d4352', '#36b0b0'],
  earrings: ['#f2c14e', '#d9dde3'],
  bow: ['#e2604f', '#e47aa8', '#efb54a', '#4a86d8', '#8d66cf'],
};
/** Badge (lanyard) colors of the subagents. */
export const LANYARDS = ['#f2b33d', '#e2604f', '#4a86d8', '#4bab72', '#8d66cf', '#36b0b0'] as const;

/** Hair style weights by look. */
export const HAIR_WEIGHTS: Record<Look, Weights<HairStyle>> = {
  m: {
    short: 16,
    buzz: 9,
    spiky: 9,
    side_part: 12,
    curly: 9,
    afro: 6,
    bob: 2,
    long: 4,
    ponytail: 3,
    bun: 4,
    pigtails: 0.4,
    mohawk: 4,
    bald: 5,
    wavy: 9,
  },
  f: {
    short: 4,
    buzz: 1.2,
    spiky: 2,
    side_part: 4,
    curly: 9,
    afro: 7,
    bob: 13,
    long: 16,
    ponytail: 13,
    bun: 10,
    pigtails: 6,
    mohawk: 1,
    bald: 0.4,
    wavy: 13,
  },
};

/** Top style weights by look. */
export const TOP_WEIGHTS: Record<Look, Weights<TopStyle>> = {
  m: { tshirt: 20, hoodie: 16, shirt_tie: 10, sweater: 13, jacket: 13, blouse: 2, polo: 14 },
  f: { tshirt: 17, hoodie: 14, shirt_tie: 5, sweater: 14, jacket: 12, blouse: 20, polo: 8 },
};

/** Accessory weights by look. */
export const ACCESSORY_WEIGHTS: Record<Look, Weights<Accessory>> = {
  m: { none: 40, glasses: 18, sunglasses: 4, headphones: 13, cap: 7, beanie: 6, earrings: 2, bow: 0.3 },
  f: { none: 36, glasses: 16, sunglasses: 4, headphones: 11, cap: 4, beanie: 5, earrings: 13, bow: 7 },
};

/** Facial hair weights (only drawn for the male look). */
export const FACIAL_WEIGHTS: Weights<FacialHair> = { none: 62, stubble: 12, beard: 13, mustache: 7, goatee: 6 };

/** Bottom style weights by look. */
export const BOTTOM_WEIGHTS: Record<Look, Weights<BottomStyle>> = {
  m: { pants: 88, shorts: 12, skirt: 0 },
  f: { pants: 62, shorts: 10, skirt: 28 },
};
