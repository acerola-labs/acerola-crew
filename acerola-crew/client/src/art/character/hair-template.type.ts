// ASCII head and hair templates (pure). 14-column grid: column c becomes x = c + 5 in the
// character sprite and row r becomes y = r + 3 (standing). The head takes columns 1..12 and
// rows 4..14; ears on columns 0 and 13 (rows 10-11) from the front/back and on column 8 in profile.
//
// Hair legend: o = base, h = light, H = highlight, d = shadow, D = deep shadow,
// z = shaved (hair blended with the skin), k = skin highlight (bald), a = accessory (hair tie).
// Head legend: s = skin, S = shaded skin, L = light skin, e/E = eye (top/bottom),
// b = blush, m = mouth, r = inner ear.

/** A rectangular ASCII template placed on the character grid. */
export interface Tpl {
  /** Column offset on the grid (may be negative for wide volumes). */
  x: number;
  /** First row on the grid. */
  y: number;
  rows: readonly string[];
}

/** Layers of a hairstyle in one direction: `back` goes behind the body; `front` goes over the head. */
export interface HairLayers {
  front?: Tpl;
  back?: Tpl;
}

/** The three head views the templates are drawn for; 'side' faces left (right = mirror). */
export type HeadView = 'down' | 'up' | 'side';

/** Layers of one hairstyle for each head view. */
export type HairByView = Readonly<Record<HeadView, HairLayers>>;
