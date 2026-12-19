// The pattern painted on a wall face (stripes, tiles, wood panel, brick, glass, marble, or a plain speckled finish). Every painter
// draws only inside the face area of a wall column; the cap, the shadow under it and the baseboard are added by walls.module.ts.
import { TILE, type WallPattern, type WallStyle } from '../api.type';
import { mix, ramp, shade } from '../core/color/color.module';
import type { PixelBuf } from '../core/pixbuf/pixbuf.module';
import { rngOf, type Rng } from '../furniture/kit.module';

/** Everything a pattern painter needs about the wall column it paints. */
export interface WallFaceContext {
  /** The column being painted (16px wide). */
  buf: PixelBuf;
  /** The wall's look. */
  style: WallStyle;
  /** Which variant of the wall this is (varies the exterior speckles). */
  variant: number;
  /** Index of the column along the wall. */
  col: number;
  /** Deterministic random numbers for this column. */
  random: Rng;
  /** First row of the face area, just under the cap. */
  faceTop: number;
  /** Height of the face area (between the cap and the baseboard). */
  faceHeight: number;
}

/** Draws one pattern into the face area of a wall column. */
type PatternPainter = (context: WallFaceContext) => void;

const BRICK_WIDTH = 8;
const BRICK_HEIGHT = 4;
const TILE_ROW_HEIGHT = 6;
const WOOD_PANEL_RATIO = 0.45;

function paintStripes({ buf, style, faceTop, faceHeight }: WallFaceContext): void {
  const stripe = shade(style.base, -0.035);
  for (let x = 0; x < TILE; x += 4) buf.rect(x, faceTop, 2, faceHeight, stripe);
  for (let x = 1; x < TILE; x += 4) buf.vline(x, faceTop, faceTop + faceHeight - 1, shade(style.base, -0.02));
}

/** Rows of small tiles: grout lines every 6px and staggered vertical joints. */
function paintTiles({ buf, style, faceTop, faceHeight }: WallFaceContext): void {
  const grout = shade(style.base, -0.09);
  for (let y = faceTop; y < faceTop + faceHeight; y++) {
    if ((y - faceTop) % TILE_ROW_HEIGHT === TILE_ROW_HEIGHT - 1) buf.hline(0, TILE - 1, y, grout);
  }
  for (let rowTop = 0; rowTop < faceHeight; rowTop += TILE_ROW_HEIGHT) {
    const stagger = (Math.floor(rowTop / TILE_ROW_HEIGHT) % 2) * 4;
    for (let x = stagger; x < TILE + 8; x += 8)
      buf.vline((x + 7) % 16, faceTop + rowTop, Math.min(faceTop + faceHeight - 1, faceTop + rowTop + 4), grout);
    buf.hline(0, TILE - 1, faceTop + rowTop, shade(style.base, 0.035));
  }
}

/** Wood paneling on the lower part of the wall with a chair-rail molding; the upper part stays plain. */
function paintWoodPanel({ buf, style, faceTop, faceHeight }: WallFaceContext): void {
  const wood = ramp(mix('#b98a5e', style.base, 0.15), 0.04);
  const top = faceTop + Math.floor(faceHeight * WOOD_PANEL_RATIO);
  buf.rect(0, top, TILE, faceTop + faceHeight - top, wood.base);
  for (let x = 0; x < TILE; x += 4) {
    buf.vline(x, top, faceTop + faceHeight - 1, wood.dk);
    buf.vline(x + 1, top + 1, faceTop + faceHeight - 1, wood.lt);
  }
  buf.hline(0, TILE - 1, top - 1, wood.hi);
  buf.hline(0, TILE - 1, top, wood.lt);
  buf.hline(0, TILE - 1, top + 1, wood.dk);
}

/** One 8x4 brick (7x3 of body, the rest is mortar) whose left edge is at `left` and top edge at `top`. */
function paintBrick(context: WallFaceContext, brickTones: readonly string[], position: { left: number; top: number }): void {
  const { buf, faceTop, faceHeight, random } = context;
  const { left, top } = position;
  const faceBottom = faceTop + faceHeight;
  const tone = brickTones[Math.floor(random() * 4)];
  for (let x = Math.max(0, left); x < Math.min(TILE, left + 7); x++) {
    for (let y = top; y < Math.min(faceBottom, top + 3); y++) buf.set(x, y, y === top ? shade(tone, 0.03) : tone);
  }
  const mortarColumn = left + 7;
  if (mortarColumn >= 0 && mortarColumn < TILE) buf.vline(mortarColumn, top, Math.min(faceBottom - 1, top + 2), mortarOf(context.style));
}

function mortarOf(style: WallStyle): string {
  return mix(style.base, '#e9e4dc', 0.5);
}

/** 8x4 bricks with mortar in staggered rows; a random tone per brick and a lit top edge. */
function paintBricks(context: WallFaceContext): void {
  const { buf, style, faceTop, faceHeight } = context;
  const bricks = ramp(style.base, 0.035);
  const brickTones = [bricks.lt, bricks.base, bricks.base, bricks.dk];
  for (let row = 0; row * BRICK_HEIGHT < faceHeight; row++) {
    const top = faceTop + row * BRICK_HEIGHT;
    const stagger = row % 2 ? BRICK_WIDTH / 2 : 0;
    for (let left = -BRICK_WIDTH; left < TILE; left += BRICK_WIDTH) paintBrick(context, brickTones, { left: left + stagger, top });
    if (top + 3 < faceTop + faceHeight) buf.hline(0, TILE - 1, top + 3, mortarOf(style));
  }
}

/** Glass wall: a translucent face with mullions; the world shows through. */
function paintGlass({ buf, col, faceTop, faceHeight }: WallFaceContext): void {
  buf.clearRect(0, faceTop, TILE, faceHeight);
  buf.rect(0, faceTop, TILE, faceHeight, 'rgba(175,215,238,0.38)');
  buf.vline(0, faceTop, faceTop + faceHeight - 1, 'rgba(195,202,212,0.95)');
  buf.hline(0, TILE - 1, faceTop, 'rgba(255,255,255,0.45)');
  for (let i = 0; i < faceHeight; i++) {
    const x = (col * 5 + 11 - i) & 15;
    buf.set(x, faceTop + i, 'rgba(255,255,255,0.35)');
    buf.set((x + 1) & 15, faceTop + i, 'rgba(255,255,255,0.18)');
  }
}

/** Two wandering veins (one dark, one light) running down the face of a marble wall. */
function paintMarbleVeins({ buf, random, faceTop, faceHeight }: WallFaceContext): void {
  for (let vein = 0; vein < 2; vein++) {
    let x = random() * TILE;
    for (let y = 0; y < faceHeight; y++) {
      buf.set(Math.floor(x) & 15, faceTop + y, vein ? 'rgba(120,126,138,0.4)' : 'rgba(250,250,252,0.55)');
      x += (random() - 0.35) * 1.4;
    }
  }
}

/** Gray marble pediment (bar counter): slabs with veins. */
function paintMarble(context: WallFaceContext): void {
  const { buf, style, col, random, faceTop, faceHeight } = context;
  buf.rect(0, faceTop, TILE, faceHeight, mix('#c9cdd3', style.base, 0.25));
  paintMarbleVeins(context);
  for (let i = 0; i < 8; i++)
    buf.set(Math.floor(random() * TILE), faceTop + Math.floor(random() * faceHeight), random() < 0.5 ? '#d8dbe0' : '#b8bdc6');
  buf.hline(0, TILE - 1, faceTop + Math.floor(faceHeight / 2), 'rgba(120,126,138,0.35)');
  if (col % 2 === 1) buf.vline(TILE - 1, faceTop, faceTop + faceHeight - 1, 'rgba(120,126,138,0.35)');
}

/** Scatters `count` specks of the given colors over a 16x32 column. */
function speckle(buf: PixelBuf, seed: number, count: number, colors: readonly string[]): void {
  const random = rngOf(seed, 91);
  for (let i = 0; i < count; i++) {
    buf.set(Math.floor(random() * TILE), Math.floor(random() * TILE * 2), colors[Math.floor(random() * colors.length)]);
  }
}

/** A plain wall; the exterior ones get a light speckle. */
function paintPlain({ buf, style, variant, col }: WallFaceContext): void {
  if (style.exterior) speckle(buf, variant * 13 + col, 5, [shade(style.base, -0.03), shade(style.base, 0.03)]);
}

/** The painter of each wall pattern. */
const PATTERN_PAINTERS: Readonly<Record<WallPattern, PatternPainter>> = {
  plain: paintPlain,
  stripes: paintStripes,
  tiles: paintTiles,
  wood_panel: paintWoodPanel,
  brick: paintBricks,
  glass: paintGlass,
  marble: paintMarble,
};

/** Paints a wall pattern into the face area of a wall column (an unknown pattern paints nothing). */
export function paintWallPattern(pattern: WallPattern, context: WallFaceContext): void {
  PATTERN_PAINTERS[pattern]?.(context);
}
