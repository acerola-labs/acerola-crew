// ASCII head and hair templates (pure). 14-column grid: column c becomes x = c + 5 in the
// character sprite and row r becomes y = r + 3 (standing). The head takes columns 1..12 and
// rows 4..14; ears on columns 0 and 13 (rows 10-11) from the front/back and on column 8 in profile.
//
// Hair legend: o = base, h = light, H = highlight, d = shadow, D = deep shadow,
// z = shaved (hair blended with the skin), k = skin highlight (bald), a = accessory (hair tie).
// Head legend: s = skin, S = shaded skin, L = light skin, e/E = eye (top/bottom),
// b = blush, m = mouth, r = inner ear.
import type { HairStyle } from '../api.type';
import type { HairByView } from './hair-template.type';
import { CURLY_HAIR_STYLES } from './hair-curly.data';
import { LONG_HAIR_STYLES } from './hair-long.data';
import { SHORT_HAIR_STYLES } from './hair-short.data';
import { STYLED_HAIR_STYLES } from './hair-styled.data';

export { HEAD_BASE } from './head-base.data';
export type { HairByView, HairLayers, HeadView, Tpl } from './hair-template.type';

/** Hairstyles by direction. 'side' is drawn facing left (right = mirror). */
export const HAIR: Readonly<Record<HairStyle, HairByView>> = {
  ...SHORT_HAIR_STYLES,
  ...CURLY_HAIR_STYLES,
  ...LONG_HAIR_STYLES,
  ...STYLED_HAIR_STYLES,
};

/** Styles whose texture gets a dotted pattern of curls. */
export const TEXTURED: ReadonlySet<HairStyle> = new Set<HairStyle>(['curly', 'afro']);
