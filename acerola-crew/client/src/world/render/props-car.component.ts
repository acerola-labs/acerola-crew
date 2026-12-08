// Procedural car sprite of the outdoor area: a side view (3/4) facing right, mirrored on demand.
import { makeCanvas, shadowEllipse, type PropSprite } from './prop-kit.util';
import { paintLayers } from './props-paint.util';

/** Body, shade and highlight colors of a car. */
export type CarPalette = readonly [string, string, string];

/** The car paint jobs, picked by variant. */
export const CAR_COLORS: readonly CarPalette[] = [
  ['#d9534a', '#a83a33', '#f08a80'],
  ['#3f7fd8', '#2c5ea6', '#7fb0f0'],
  ['#f2f2ee', '#c4c6c8', '#ffffff'],
  ['#f2b33d', '#c88a1f', '#ffd889'],
  ['#2fb3a3', '#1f8579', '#79dccf'],
  ['#4a5468', '#323a4a', '#76819a'],
];
const OUTLINE = '#2e3648';
const WHEEL_X = [7, 25];

/** Outline, paint, highlight and shade of the body. */
function paintBody(ctx: CanvasRenderingContext2D, palette: CarPalette): void {
  const [body, dark, light] = palette;
  paintLayers(ctx, [
    [OUTLINE, [2, 8, 32, 8], [8, 3, 18, 6]],
    [body, [3, 9, 30, 6], [9, 4, 16, 5]],
    [light, [3, 9, 30, 1], [9, 4, 16, 1]],
    [dark, [3, 13, 30, 2]],
  ]);
}

/** Windows, head light and tail light. */
function paintGlassAndLights(ctx: CanvasRenderingContext2D): void {
  paintLayers(ctx, [
    ['#3a5f86', [10, 5, 6, 3], [18, 5, 6, 3]],
    ['#9cc7ec', [10, 5, 2, 1], [18, 5, 2, 1]],
    ['#fff3c4', [32, 10, 2, 2]],
    ['#e04a3a', [2, 10, 1, 2]],
  ]);
}

/** Both wheels. */
function paintWheels(ctx: CanvasRenderingContext2D): void {
  for (const wheelX of WHEEL_X) {
    paintLayers(ctx, [
      [OUTLINE, [wheelX, 13, 5, 5]],
      ['#6b7385', [wheelX + 1, 14, 3, 3]],
      ['#9aa3b5', [wheelX + 2, 15, 1, 1]],
    ]);
  }
}

/** Draws a car with the given palette; `flip` mirrors it to face left. */
export function buildCarSprite(palette: CarPalette, flip: boolean): PropSprite {
  const [canvas, ctx] = makeCanvas(36, 20);
  if (flip) {
    ctx.translate(36, 0);
    ctx.scale(-1, 1);
  }
  shadowEllipse(ctx, 18, 17, 16, 2, 0.3);
  paintBody(ctx, palette);
  paintGlassAndLights(ctx);
  paintWheels(ctx);
  return { canvas, ax: 18, ay: 17 };
}
