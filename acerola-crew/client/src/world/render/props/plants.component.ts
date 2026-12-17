// Procedural plant props of the outdoor area (trees, pines, bushes, flowers, hedges, rocks). Same art direction as the art
// module: dark blue-gray outline, 3-4 tones per material, light coming from above/left.
import { mulberry32 } from '../../../../../shared/hash.util';
import { makeCanvas, Painter, paintCanopy, shadowEllipse, toneIndexOf, type PropSprite } from '../prop-kit.util';

const TRUNK_LIGHT = '#8a6243';
const TRUNK_MID = '#6b4a32';
const TRUNK_DARK = '#4a3222';

/** Foliage tone sets (dark to light) a tree picks from. */
const TREE_TONES: readonly string[][] = [
  ['#2f6a43', '#3f8550', '#5aa45d', '#86c873'],
  ['#356b3c', '#4b8a45', '#6aa956', '#9fcf74'],
  ['#2c6250', '#3a7e5f', '#53a071', '#82c489'],
];
const TREE_OUTLINE = '#25463a';

/** Paints a vertical trunk of the given columns: lit left edge, shaded right edge. */
function paintTrunk(painter: Painter, columns: { from: number; until: number; top: number; bottom: number }): void {
  const { from, until, top, bottom } = columns;
  const last = until - 1;
  for (let y = top; y < bottom; y++) {
    for (let x = from; x < until; x++) painter.set(x, y, x === from ? TRUNK_LIGHT : x === last ? TRUNK_DARK : TRUNK_MID);
  }
}

/** A round-canopy tree. */
export function treeSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(36, 48);
  shadowEllipse(ctx, 18, 45, 12, 3, 0.25);
  const painter = new Painter(ctx, 36, 48);
  paintTrunk(painter, { from: 16, until: 21, top: 30, bottom: 46 });
  painter.set(15, 45, TRUNK_DARK);
  painter.set(21, 45, TRUNK_DARK);
  const radius = 11 + Math.floor(rng() * 3);
  const tones = TREE_TONES[Math.floor(rng() * TREE_TONES.length)];
  paintCanopy(painter, rng, { cx: 18, cy: 18, radius, tones, outline: TREE_OUTLINE });
  painter.flush();
  return { canvas, ax: 18, ay: 45 };
}

const PINE_TONES = ['#24533f', '#2f6b4f', '#3f8a5f', '#62ab79'];
const PINE_EDGE = '#1d3f33';
/** Light levels above which a pine pixel moves up one tone. */
const PINE_THRESHOLDS = [-0.6, -0.1, 0.5];
const PINE_LAYERS = 4;
const PINE_CENTER = 14;

/** Paints one triangular tier of a pine. */
function paintPineTier(painter: Painter, rng: () => number, tier: number): void {
  const top = 4 + tier * 8;
  const bottom = top + 14;
  for (let y = top; y < bottom; y++) {
    const half = Math.round(((y - top) / (bottom - top)) * (5 + tier * 2.2));
    for (let x = PINE_CENTER - half; x <= PINE_CENTER + half; x++) {
      const edge = x === PINE_CENTER - half || x === PINE_CENTER + half || y === bottom - 1;
      const light = (PINE_CENTER - x) / (half + 1) - (y - top) / (bottom - top) + (rng() - 0.5) * 0.5;
      painter.set(x, y, edge ? PINE_EDGE : PINE_TONES[PINE_THRESHOLDS.filter((limit) => light > limit).length]);
    }
  }
}

/** A conifer made of stacked tiers. */
export function pineSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(28, 48);
  shadowEllipse(ctx, 14, 45, 9, 3, 0.25);
  const painter = new Painter(ctx, 28, 48);
  paintTrunk(painter, { from: 12, until: 16, top: 38, bottom: 46 });
  for (let tier = 0; tier < PINE_LAYERS; tier++) paintPineTier(painter, rng, tier);
  painter.flush();
  return { canvas, ax: 14, ay: 45 };
}

const BLOSSOM_COLORS = ['#f2d14b', '#f28aa5', '#ffffff'];

/** A small bush, sometimes with a few blossoms. */
export function bushSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(22, 16);
  shadowEllipse(ctx, 11, 14, 9, 2, 0.22);
  const painter = new Painter(ctx, 22, 16);
  paintCanopy(painter, rng, { cx: 11, cy: 9, radius: 6, tones: ['#34663f', '#47864c', '#62a45a', '#8cc66f'], outline: '#264a36' });
  if (rng() < 0.6) {
    const color = BLOSSOM_COLORS[Math.floor(rng() * 3)];
    for (let i = 0; i < 4; i++) painter.set(6 + Math.floor(rng() * 10), 5 + Math.floor(rng() * 6), color);
  }
  painter.flush();
  return { canvas, ax: 11, ay: 14 };
}

const FLOWER_COLORS = ['#e8574a', '#f2c94c', '#f08bb0', '#ffffff', '#9b7be0'];

/** Color of one flowerbed pixel: stone border (darker at the bottom) around the soil. */
function flowerbedColor(x: number, y: number): string {
  const border = y === 4 || y === 12 || x === 1 || x === 28;
  if (!border) return '#6a4b35';
  return y === 12 ? '#8d8a82' : '#b9b5aa';
}

/** A flowerbed: stone border, soil and scattered flowers. */
export function flowersSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(30, 14);
  const painter = new Painter(ctx, 30, 14);
  for (let y = 4; y < 13; y++) {
    for (let x = 1; x < 29; x++) painter.set(x, y, flowerbedColor(x, y));
  }
  for (let i = 0; i < 26; i++) {
    const x = 3 + Math.floor(rng() * 24);
    const y = 2 + Math.floor(rng() * 9);
    painter.set(x, y + 1, '#3f8550');
    painter.set(x, y, rng() < 0.75 ? FLOWER_COLORS[Math.floor(rng() * FLOWER_COLORS.length)] : '#5aa45d');
  }
  painter.flush();
  return { canvas, ax: 15, ay: 13 };
}

const HEDGE_EDGE = '#264a36';

/** Color of a hedge pixel from its light level (lit top, shaded bottom). */
function hedgeTone(light: number): string {
  if (light > 0) return '#6aa956';
  return light > -0.4 ? '#4b8a45' : '#356b3c';
}

/** How many pixels the hedge row `y` is inset on each side (rounded top corners). */
function hedgeInset(y: number): number {
  if (y === 3) return 2;
  return y === 4 ? 1 : 0;
}

/** A low clipped hedge with rounded top corners. */
export function hedgeSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(34, 16);
  shadowEllipse(ctx, 17, 14, 15, 2, 0.2);
  const painter = new Painter(ctx, 34, 16);
  for (let y = 3; y < 14; y++) {
    for (let x = 1; x < 33; x++) {
      const inset = hedgeInset(y);
      if (x < 1 + inset || x > 32 - inset) continue;
      const edge = y === 3 || y === 13 || x === 1 + inset || x === 32 - inset;
      const light = -(y - 3) / 10 + (rng() - 0.5) * 0.6;
      painter.set(x, y, edge ? HEDGE_EDGE : hedgeTone(light));
    }
  }
  painter.flush();
  return { canvas, ax: 17, ay: 14 };
}

/** A gray boulder. */
export function rockSprite(seed: number): PropSprite {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(16, 12);
  const painter = new Painter(ctx, 16, 12);
  paintCanopy(painter, rng, { cx: 8, cy: 7, radius: 4, tones: ['#7d8590', '#959da8', '#b3bac4', '#d3d8de'], outline: '#4d5562' });
  painter.flush();
  return { canvas, ax: 8, ay: 11 };
}
