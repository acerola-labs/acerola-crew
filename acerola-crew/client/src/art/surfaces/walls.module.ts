// Wall textures (pure): each function generates ONE column/tile as a PixelBuf; the per-frame drawing (art/art.module.ts) only copies
// those tiles, already converted to canvas.
import { TILE, type WallPattern, type WallStyle } from '../api.type';
import { mix, shade } from '../core/color/color.module';
import { PixelBuf } from '../core/pixbuf/pixbuf.module';
import { rngOf } from '../furniture/kit.module';
import { paintWallPattern } from './wall-patterns.module';

/** Height of the north wall face (two tiles). */
export const WALL_FACE_H = TILE * 2;
/** Height of the dark cap on top of the north wall face. */
export const WALL_CAP_H = 4;
/** Height of the baseboard at the foot of the north wall face. */
export const BASEBOARD_H = 3;

const SOUTH_CAP_H = 6;
const SOUTH_TRIM_H = 2;
const EXTERIOR_CAP = '#4a4f5c';
const INTERIOR_CAP = '#3d4356';
const SOUTH_BRICK_LINE_SPACING = 3;

/** Cap color (top of the wall), slightly tinted by the wall color. */
export function capColor(style: WallStyle): string {
  return mix(style.exterior ? EXTERIOR_CAP : INTERIOR_CAP, style.base, 0.1);
}

function trimOf(style: WallStyle): string {
  return style.trim ?? shade(style.base, -0.16);
}

/** Subtle top-to-bottom gradient (lighter at the top) over the face area. */
function paintFaceGradient(buf: PixelBuf, base: string, face: { top: number; height: number }): void {
  for (let y = 0; y < face.height; y++) buf.hline(0, TILE - 1, face.top + y, shade(base, 0.02 - (y / face.height) * 0.035));
}

/** The dark cap with a lit top edge and a shaded bottom edge. */
function paintCap(buf: PixelBuf, cap: string): void {
  buf.rect(0, 0, TILE, WALL_CAP_H, cap);
  buf.hline(0, TILE - 1, 0, shade(cap, 0.08));
  buf.hline(0, TILE - 1, WALL_CAP_H - 1, shade(cap, -0.06));
}

function paintBaseboard(buf: PixelBuf, trim: string): void {
  const top = WALL_FACE_H - BASEBOARD_H;
  buf.rect(0, top, TILE, BASEBOARD_H, trim);
  buf.hline(0, TILE - 1, top, shade(trim, 0.08));
  buf.hline(0, TILE - 1, WALL_FACE_H - 1, shade(trim, -0.08));
}

/** A 16x32 column of the north wall face (cap + pattern + baseboard). */
export function wallFaceTile(style: WallStyle, variant: number, col: number): PixelBuf {
  const buf = new PixelBuf(TILE, WALL_FACE_H);
  const pattern: WallPattern = style.pattern ?? 'plain';
  const face = { top: WALL_CAP_H, height: WALL_FACE_H - WALL_CAP_H - BASEBOARD_H };
  paintFaceGradient(buf, style.base, face);
  const random = rngOf(variant * 31 + col, 43);
  paintWallPattern(pattern, { buf, style, variant, col, random, faceTop: face.top, faceHeight: face.height });
  // Shadow cast by the cap.
  if (pattern !== 'glass') buf.hline(0, TILE - 1, face.top, shade(style.base, -0.06));
  paintCap(buf, capColor(style));
  paintBaseboard(buf, trimOf(style));
  return buf;
}

/** A 16x16 tile of the south wall (cap + low wall). */
export function southWallTile(style: WallStyle, col: number): PixelBuf {
  const buf = new PixelBuf(TILE, TILE);
  const cap = capColor(style);
  buf.rect(0, 0, TILE, SOUTH_CAP_H, cap);
  buf.hline(0, TILE - 1, 0, shade(cap, 0.08));
  buf.hline(0, TILE - 1, SOUTH_CAP_H - 1, shade(cap, -0.05));
  const face = shade(style.base, -0.05);
  buf.rect(0, SOUTH_CAP_H, TILE, TILE - SOUTH_CAP_H, face);
  buf.hline(0, TILE - 1, SOUTH_CAP_H, shade(face, -0.06));
  const trim = trimOf(style);
  buf.rect(0, TILE - SOUTH_TRIM_H, TILE, SOUTH_TRIM_H, trim);
  buf.hline(0, TILE - 1, TILE - SOUTH_TRIM_H, shade(trim, 0.06));
  if (style.pattern === 'brick' || style.exterior) {
    for (let y = SOUTH_CAP_H + 2; y < TILE - SOUTH_TRIM_H; y += SOUTH_BRICK_LINE_SPACING) buf.hline(0, TILE - 1, y, shade(face, -0.035));
  }
  if (col % 4 === 3) buf.set(TILE - 1, SOUTH_CAP_H + 1, shade(face, -0.03));
  return buf;
}
