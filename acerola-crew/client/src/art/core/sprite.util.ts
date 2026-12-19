// Buffer sprites (pure) and drawing sheets whose origin sits at the furniture footprint.
import { TILE, type Rect, type SpriteRectName } from '../api.type';
import { PixelBuf } from './pixbuf/pixbuf.module';

/** Named dynamic regions of a sprite (screen, board, glass...) in sprite pixels. */
export type Rects = Partial<Record<SpriteRectName, Rect>>;

/** Margin (px) around a floor furniture footprint, on each side. */
const FLOOR_SIDE_MARGIN = 4;
/** Margin (px) below a floor furniture footprint. */
const FLOOR_DOWN_MARGIN = 3;
/** Margin (px) at each side of a wall item. */
const WALL_SIDE_MARGIN = 2;
/** Wall face height (two tiles) plus a 4px cap above the baseboard line. */
const WALL_SHEET_UP = TILE * 2 + 4;
/** Rows kept below the baseboard line of a wall item. */
const WALL_SHEET_DOWN = 2;

/** Pure equivalent of Sprite: a buffer plus its anchor and its dynamic regions. */
export interface BufSprite {
  /** The pixels. */
  buf: PixelBuf;
  /** Anchor x (px in the buffer). */
  ax: number;
  /** Anchor y (px in the buffer). */
  ay: number;
  /** Dynamic regions in buffer pixels. */
  rects?: Rects;
}

/** A furniture piece as two buffer sprites: the base and the optional front layer drawn over whoever sits or stands in it. */
export interface BufFurniture {
  /** The piece itself. */
  base: BufSprite;
  /** Drawn on top of the occupant (chair back, booth door). */
  front?: BufSprite;
}

/**
 * Sheet for floor furniture: the drawing uses footprint coordinates, where (0, 0) is the footprint's top-left corner and
 * (w*TILE, h*TILE) its bottom-right one. The anchor is the bottom center.
 */
// quality-allow: footprint (2 numbers), height and the optional margins; ~60 furniture builders pass them positionally
export function floorSheet(wTiles: number, hTiles: number, up: number, side = FLOOR_SIDE_MARGIN, down = FLOOR_DOWN_MARGIN): BufSprite {
  const buf = new PixelBuf(wTiles * TILE + side * 2, up + hTiles * TILE + down);
  buf.ox = side;
  buf.oy = up;
  return { buf, ax: side + (wTiles * TILE) / 2, ay: up + hTiles * TILE };
}

/**
 * Sheet for wall items: x = 0 is the left edge of the wall stretch and y = 0 is the baseboard line (the wall face goes from
 * y = -2*TILE up to 0). The anchor is the bottom center of the stretch.
 */
export function wallSheet(wTiles: number, side = WALL_SIDE_MARGIN): BufSprite {
  const buf = new PixelBuf(wTiles * TILE + side * 2, WALL_SHEET_UP + WALL_SHEET_DOWN);
  buf.ox = side;
  buf.oy = WALL_SHEET_UP;
  return { buf, ax: side + (wTiles * TILE) / 2, ay: WALL_SHEET_UP };
}

/** Converts a rectangle in drawing coordinates (with origin) to sprite pixels. */
// quality-allow: sprite plus a rectangle (x, y, w, h); called from many furniture builders, positionally
export function rectAt(sprite: BufSprite, x: number, y: number, w: number, h: number): Rect {
  return { x: x + sprite.buf.ox, y: y + sprite.buf.oy, w, h };
}

/** Crops the sprite to its visible content, preserving the anchor and the regions. */
export function trim(sprite: BufSprite): BufSprite {
  const bounds = sprite.buf.bounds();
  if (!bounds) return sprite;
  const buf = sprite.buf.crop(bounds.x, bounds.y, bounds.w, bounds.h);
  let rects: Rects | undefined;
  if (sprite.rects) {
    rects = {};
    for (const [name, rect] of Object.entries(sprite.rects) as [SpriteRectName, Rect][]) {
      rects[name] = { x: rect.x - bounds.x, y: rect.y - bounds.y, w: rect.w, h: rect.h };
    }
  }
  return { buf, ax: sprite.ax - bounds.x, ay: sprite.ay - bounds.y, rects };
}
