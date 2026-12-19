// Faces and shadows of 3/4-view furniture (pure).
// 3/4 convention: lighter top (lt) with a bright front edge (hi), front face in base/dk,
// light coming from the top left (right side darker).
import type { Rect } from '../api.type';
import type { Ramp } from '../core/color/color.module';
import type { PixelBuf } from '../core/pixbuf/pixbuf.module';
import { rngOf } from './random.util';

const SHADOW_RGB = '28,32,52';
/** Share of the contact shadow opacity used on the shadow edges. */
const SHADOW_EDGE_FALLOFF = 0.55;
const GRAIN_SALT = 7;

/** Options of the wood grain texture. */
export interface WoodGrainOptions {
  mat: Ramp;
  seed: number;
  /** Vertical strokes instead of horizontal ones. */
  vertical?: boolean;
}

/** Top face (table top): light base, slightly darker back edge and a bright front edge. */
export function topFace(buf: PixelBuf, area: Rect, mat: Ramp): void {
  const { x, y, w, h } = area;
  buf.rect(x, y, w, h, mat.lt);
  if (h > 2) buf.hline(x, x + w - 1, y, mat.base);
  buf.hline(x, x + w - 1, y + h - 1, mat.hi);
}

/** Front face: base colour, with a dark last line and shaded side edges. */
export function frontFace(buf: PixelBuf, area: Rect, mat: Ramp): void {
  const { x, y, w, h } = area;
  buf.rect(x, y, w, h, mat.base);
  buf.hline(x, x + w - 1, y + h - 1, mat.dk);
  buf.vline(x + w - 1, y, y + h - 1, mat.dk);
  if (h > 1) buf.hline(x, x + w - 1, y, mat.base);
}

/** Draws horizontal grain strokes (interrupted lines) over a rectangle. */
function horizontalGrain(buf: PixelBuf, area: Rect, options: WoodGrainOptions): void {
  const { x, y, w, h } = area;
  const rnd = rngOf(options.seed, GRAIN_SALT);
  for (let row = y + 1; row < y + h - 1; row += 2 + Math.floor(rnd() * 2)) {
    const startX = x + Math.floor(rnd() * w);
    const length = 3 + Math.floor(rnd() * (w / 2));
    for (let col = startX; col < Math.min(x + w, startX + length); col++) buf.set(col, row, options.mat.base);
  }
}

/** Draws vertical grain strokes (interrupted lines) over a rectangle. */
function verticalGrain(buf: PixelBuf, area: Rect, options: WoodGrainOptions): void {
  const { x, y, w, h } = area;
  const rnd = rngOf(options.seed, GRAIN_SALT);
  for (let col = x + 2; col < x + w - 1; col += 3 + Math.floor(rnd() * 2)) {
    const startY = y + Math.floor(rnd() * h);
    const length = 2 + Math.floor(rnd() * (h - 1));
    for (let row = startY; row < Math.min(y + h, startY + length); row++) buf.set(col, row, options.mat.base);
  }
}

/** Subtle wood grain texture over a rectangle (interrupted strokes, horizontal or vertical). */
export function woodGrain(buf: PixelBuf, area: Rect, options: WoodGrainOptions): void {
  if (options.vertical) verticalGrain(buf, area, options);
  else horizontalGrain(buf, area, options);
}

/** Rounded rectangular contact shadow, composited underneath what is already drawn. */
export function contact(buf: PixelBuf, area: Rect, alpha = 0.2): void {
  const { x, y, w, h } = area;
  const strong = `rgba(${SHADOW_RGB},${alpha})`;
  const soft = `rgba(${SHADOW_RGB},${alpha * SHADOW_EDGE_FALLOFF})`;
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) {
      const sideEdge = col === x || col === x + w - 1;
      if (sideEdge && (row === y || row === y + h - 1)) continue;
      buf.under(col, row, sideEdge || row === y + h - 1 ? soft : strong);
    }
  }
}

/** Rectangle composited underneath what already exists (shadows in see-through areas). */
export function underRect(buf: PixelBuf, area: Rect, color: string): void {
  const { x, y, w, h } = area;
  for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) buf.under(col, row, color);
}

/** Options of the glass pane. */
export interface GlassOptions {
  alpha?: number;
  /** Whether to draw the diagonal reflections (default true). */
  streaks?: boolean;
  /** Distance between two reflections. */
  period?: number;
  /** Horizontal shift of the reflections. */
  offset?: number;
}

/** Paints one reflection pixel when it falls inside the pane columns. */
function streakPixel(buf: PixelBuf, pane: Rect, spot: { col: number; row: number; color: string }): void {
  if (spot.col >= pane.x && spot.col < pane.x + pane.w) buf.set(spot.col, spot.row, spot.color);
}

/** Diagonal reflection bands (from bottom left to top right) over the pane. */
function glassStreaks(buf: PixelBuf, pane: Rect, options: GlassOptions): void {
  const { x, y, w, h } = pane;
  const period = options.period ?? 9;
  for (let band = -h + (options.offset ?? 0); band < w; band += period) {
    for (let i = 0; i < h; i++) {
      const col = x + band + (h - 1 - i);
      streakPixel(buf, pane, { col, row: y + i, color: 'rgba(255,255,255,0.42)' });
      streakPixel(buf, pane, { col: col + 1, row: y + i, color: 'rgba(255,255,255,0.22)' });
    }
  }
}

/** Bluish translucent glass with diagonal reflections. */
export function glass(buf: PixelBuf, area: Rect, options: GlassOptions = {}): void {
  const { x, y, w, h } = area;
  buf.rect(x, y, w, h, `rgba(168,212,238,${options.alpha ?? 0.42})`);
  if (options.streaks === false) return;
  glassStreaks(buf, area, options);
  buf.hline(x, x + w - 1, y, 'rgba(255,255,255,0.35)');
}
