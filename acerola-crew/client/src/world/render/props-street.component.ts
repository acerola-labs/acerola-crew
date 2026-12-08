// Procedural street furniture of the outdoor area (lamp post, bench, garden parasol set, entrance totem), drawn with plain
// rectangles on top of a ground shadow.
import { makeCanvas, Painter, shadowEllipse, type PropSprite } from './prop-kit.util';
import { paintLayers } from './props-paint.util';

/** A street lamp post. */
export function lampSprite(): PropSprite {
  const [canvas, ctx] = makeCanvas(10, 36);
  shadowEllipse(ctx, 5, 34, 4, 1, 0.25);
  paintLayers(ctx, [
    ['#2e3648', [4, 6, 2, 28]],
    ['#4a5468', [4, 6, 1, 28]],
    ['#2e3648', [1, 2, 8, 5]],
    ['#ffe9a8', [2, 4, 6, 2]],
    ['#fff6d6', [3, 4, 2, 1]],
    ['#3a4152', [3, 32, 4, 2]],
  ]);
  return { canvas, ax: 5, ay: 34 };
}

/** A park bench with a slatted back and seat. */
export function benchSprite(): PropSprite {
  const [canvas, ctx] = makeCanvas(26, 14);
  shadowEllipse(ctx, 13, 12, 11, 2, 0.22);
  paintLayers(ctx, [
    ['#2e3648', [3, 8, 2, 4], [21, 8, 2, 4]],
    ['#7a5232', [1, 1, 24, 3], [1, 6, 24, 3]],
    ['#a0703f', [1, 1, 24, 1], [1, 6, 24, 1]],
    ['#5b3c25', [1, 8, 24, 1], [1, 3, 24, 1]],
  ]);
  return { canvas, ax: 13, ay: 12 };
}

/** Stripe, light stripe and shade colors of a parasol. */
type ParasolPalette = readonly [string, string, string];

const PARASOL_PALETTES: readonly ParasolPalette[] = [
  ['#e8574a', '#f6efe2', '#a83a33'],
  ['#2fb3a3', '#f6efe2', '#1f8579'],
  ['#f2b33d', '#fbf4e4', '#c88a1f'],
];
const PARASOL_CENTER_X = 15.5;
const PARASOL_CENTER_Y = 8;
const PARASOL_SEGMENTS = 8;

/** Color of one pixel of the parasol canopy, or null outside the flattened octagon. */
function parasolPixel(x: number, y: number, palette: ParasolPalette): string | null {
  const [stripe, light, shade] = palette;
  const dx = (x - PARASOL_CENTER_X) / 14.5;
  const dy = (y - PARASOL_CENTER_Y) / 7.5;
  const distance = Math.abs(dx) + Math.abs(dy) * 0.55 + Math.hypot(dx, dy) * 0.45;
  if (distance > 1) return null;
  const angle = Math.atan2(y - PARASOL_CENTER_Y, x - PARASOL_CENTER_X);
  const alternate = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * PARASOL_SEGMENTS) % 2;
  const lit = y < PARASOL_CENTER_Y - 1;
  if (distance > 0.86) return shade;
  if (alternate) return lit ? '#ffffff' : light;
  return lit ? stripe : shade;
}

/** Table, two small chairs and the pole under the parasol. */
function paintParasolSet(ctx: CanvasRenderingContext2D): void {
  paintLayers(ctx, [
    ['#5b3c25', [2, 24, 6, 5], [24, 24, 6, 5]],
    ['#a0703f', [2, 24, 6, 2], [24, 24, 6, 2]],
    ['#d8dde3', [10, 24, 12, 5]],
    ['#f4f6f8', [10, 24, 12, 2]],
    ['#8d96a3', [10, 28, 12, 1]],
    ['#4a5468', [15, 11, 2, 14]],
  ]);
}

/** A garden table with a striped parasol (top view, 3/4) and two small chairs. */
export function parasolSprite(seed: number): PropSprite {
  const [canvas, ctx] = makeCanvas(32, 34);
  const palette = PARASOL_PALETTES[seed % PARASOL_PALETTES.length];
  shadowEllipse(ctx, 16, 29, 12, 3, 0.24);
  paintParasolSet(ctx);
  const painter = new Painter(ctx, 32, 34);
  for (let y = 0; y <= 15; y++) {
    for (let x = 0; x < 32; x++) {
      const color = parasolPixel(x, y, palette);
      if (color) painter.set(x, y, color);
    }
  }
  painter.set(15, 8, '#2e3648');
  painter.set(16, 8, '#2e3648');
  painter.flush();
  return { canvas, ax: 16, ay: 29 };
}

/** The entrance totem with the brand (navy and orange, like the reception sign). */
export function totemSprite(): PropSprite {
  const [canvas, ctx] = makeCanvas(14, 34);
  shadowEllipse(ctx, 7, 32, 6, 1.5, 0.25);
  paintLayers(ctx, [
    ['#141b30', [2, 2, 10, 30]],
    ['#1c2541', [3, 3, 8, 28]],
    ['#2a355a', [3, 3, 1, 28]],
    ['#f2a33a', [3, 5, 8, 2]],
    ['#f5f1e6', [4, 11, 1, 6], [8, 11, 1, 6], [5, 13, 3, 1]],
    ['#f2a33a', [5, 19, 1, 6], [6, 21, 2, 1], [8, 22, 1, 2], [6, 24, 2, 1]],
    ['#8d96a3', [1, 31, 12, 2]],
  ]);
  return { canvas, ax: 7, ay: 32 };
}
