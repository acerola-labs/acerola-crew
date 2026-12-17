// Deterministic appearance generation from a seed (pure, no DOM). The draw and the palettes used to live here and
// moved to shared/appearance-flat.ts (the draw of the character parts); this module
// re-exports them and keeps what only the character editor needs.
import {
  ACCESSORIES,
  BOTTOM_STYLES,
  FACIAL_HAIR,
  HAIR_STYLES,
  TOP_STYLES,
  type PartKey,
} from '../../../../shared/appearance/appearance.module';
import {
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
  type SeedAppearance,
} from '../../../../shared/appearance/flat.module';
import type { Appearance, TopStyle } from '../api.type';
import { tr } from '../../../../shared/i18n.module';

export { appearanceFromSeed, SKINS } from '../../../../shared/appearance/flat.module';
export type { BottomStyle, FacialHair } from '../../../../shared/appearance/flat.module';

// The format of shared/appearance-flat.ts and the art one (art/api.type.ts) must not drift apart.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _sameAppearance: Same<SeedAppearance, Appearance> = true;
void _sameAppearance;

/** Stable key of an appearance (for sprite caching). */
export function appearanceKey(appearance: Appearance): string {
  const { skin, hair, hairStyle, eyes, top, topAccent, topStyle, bottom, shoes, accessory, accessoryColor, lanyard, look } = appearance;
  return [
    skin,
    hair,
    hairStyle,
    eyes,
    top,
    topAccent,
    topStyle,
    bottom,
    shoes,
    accessory,
    accessoryColor,
    lanyard ?? '-',
    look,
    appearance.facialHair ?? '-',
    appearance.bottomStyle ?? '-',
  ].join('|');
}

// ------------------------------------------------------------------ character editor

const uniq = (list: readonly string[]): readonly string[] => [...new Set(list)];
const colorsOf = (pairs: readonly (readonly [string, number])[]): string[] => pairs.map(([color]) => color);
const ACCENTS = uniq([...LIGHT_ACCENTS, ...TOP_COLORS]);

interface TopPalettes {
  top: readonly string[];
  topAccent: readonly string[];
}

/** Top and accent colors for the styles that have their own palette; every other style uses DEFAULT_TOP_PALETTES. */
const STYLE_TOP_PALETTES: Readonly<Partial<Record<TopStyle, TopPalettes>>> = {
  shirt_tie: { top: SHIRT_COLORS, topAccent: TIE_COLORS },
  jacket: { top: JACKET_COLORS, topAccent: ACCENTS },
};
const DEFAULT_TOP_PALETTES: TopPalettes = { top: TOP_COLORS, topAccent: ACCENTS };

/** Colors of the top and of its detail for each style: the same ones the draw uses. */
function topPalettes(style: TopStyle): TopPalettes {
  return STYLE_TOP_PALETTES[style] ?? DEFAULT_TOP_PALETTES;
}

/** Options the character editor offers for each part key. */
export type EditorOptions = Readonly<Record<PartKey, readonly string[]>>;

/** Options of each part in the character editor, given the current appearance (clothing colors depend on the style). */
export function editorOptions(appearance: Appearance): EditorOptions {
  const top = topPalettes(appearance.topStyle);
  return {
    skin: SKINS,
    hair: [...colorsOf(HAIR_NATURAL), ...HAIR_FUN],
    hairStyle: HAIR_STYLES,
    eyes: uniq(EYES),
    top: top.top,
    topAccent: top.topAccent,
    topStyle: TOP_STYLES,
    bottom: colorsOf(BOTTOMS),
    bottomStyle: BOTTOM_STYLES,
    shoes: colorsOf(SHOES),
    accessory: ACCESSORIES,
    accessoryColor: ACC_COLORS[appearance.accessory],
    facialHair: FACIAL_HAIR,
  };
}

const TALL_HAIR: readonly string[] = ['afro', 'bun', 'mohawk', 'pigtails'];
const SHORT_HAIR: readonly string[] = ['bald', 'buzz'];

/**
 * A combination the draw avoids: any of these accessories with any of these hair styles. The messages are
 * functions so tr() runs at call time (the language may change) and stays a literal the i18n check can read.
 */
interface ConflictRule {
  accessories: readonly string[];
  hairStyles: readonly string[];
  whenPickingAccessory: () => string;
  whenPickingHairStyle: () => string;
}

const CONFLICT_RULES: readonly ConflictRule[] = [
  {
    accessories: ['cap', 'beanie'],
    hairStyles: TALL_HAIR,
    whenPickingAccessory: () => tr('Não combina com este cabelo'),
    whenPickingHairStyle: () => tr('Não combina com o boné ou o gorro'),
  },
  {
    accessories: ['bow'],
    hairStyles: SHORT_HAIR,
    whenPickingAccessory: () => tr('Não combina com este cabelo'),
    whenPickingHairStyle: () => tr('Não combina com o laço'),
  },
];

/** The reason a combination the draw avoids is disabled in the editor, or undefined when the choice is allowed. */
export function editorConflict(appearance: Appearance, key: PartKey, value: string): string | undefined {
  for (const rule of CONFLICT_RULES) {
    if (key === 'accessory' && rule.accessories.includes(value) && rule.hairStyles.includes(appearance.hairStyle))
      return rule.whenPickingAccessory();
    if (key === 'hairStyle' && rule.accessories.includes(appearance.accessory) && rule.hairStyles.includes(value))
      return rule.whenPickingHairStyle();
  }
  return undefined;
}

/** After switching a style: colors that do not exist in the new palette fall back to its first one. */
export function fitToOptions(appearance: Appearance): Appearance {
  const options = editorOptions(appearance);
  const fit = (value: string, list: readonly string[]): string => (list.includes(value) ? value : list[0]);
  return {
    ...appearance,
    top: fit(appearance.top, options.top),
    topAccent: fit(appearance.topAccent, options.topAccent),
    accessoryColor: fit(appearance.accessoryColor, options.accessoryColor),
  };
}
