// Sprite lookups of an area: furniture sprites with art-failure tolerance, opaque bounds of a sprite and where a wall item
// is drawn.
import { TILE, type ArtModule, type FurnitureKind, type FurnitureSprites, type Sprite } from '../../art/api.type';
import type { Box, WallVis } from './scene-types.type';

/** What `furnitureSprites` needs from a furniture piece. */
interface SpriteHolder {
  kind: FurnitureKind;
  variant?: string;
  seed: number;
  states: (FurnitureSprites | null | undefined)[];
}

/** Alpha above which a pixel counts as opaque. */
const OPAQUE_ALPHA = 16;
/** How far (px) below the top of the south wall a wall item is centered. */
const SOUTH_ITEM_DROP = 9;

/** Sprites of a furniture piece, tolerating art failures (stub, unknown variant...); cached in `states`. */
export function furnitureSprites(art: ArtModule, piece: SpriteHolder, state = 0): FurnitureSprites | null {
  const hit = piece.states[state];
  if (hit !== undefined) return hit;
  let sprites: FurnitureSprites | null = null;
  try {
    sprites = art.furnitureSprites(piece.kind, piece.variant, state, { seed: piece.seed }) ?? null;
    if (sprites && !sprites.base?.canvas) sprites = null;
  } catch {
    sprites = null;
  }
  piece.states[state] = sprites;
  return sprites;
}

const opaqueCache = new WeakMap<HTMLCanvasElement, Box>();

/** Grows the min/max corners to include the pixel at (x, y). */
function includePixel(corners: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number): void {
  if (x < corners.x0) corners.x0 = x;
  if (x > corners.x1) corners.x1 = x;
  if (y < corners.y0) corners.y0 = y;
  if (y > corners.y1) corners.y1 = y;
}

/** The box around the opaque pixels of RGBA `data`, or null when none is opaque. */
function scanOpaqueBox(data: Uint8ClampedArray, width: number, height: number): Box | null {
  const corners = { x0: width, y0: height, x1: -1, y1: -1 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > OPAQUE_ALPHA) includePixel(corners, x, y);
    }
  }
  if (corners.x1 < 0) return null;
  return { x: corners.x0, y: corners.y0, w: corners.x1 - corners.x0 + 1, h: corners.y1 - corners.y0 + 1 };
}

/** Box of the opaque pixels of a canvas (cached per canvas). */
export function opaqueBounds(canvas: HTMLCanvasElement): Box {
  const hit = opaqueCache.get(canvas);
  if (hit) return hit;
  let box: Box = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  try {
    const ctx = canvas.getContext('2d');
    if (ctx && canvas.width > 0 && canvas.height > 0) {
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      box = scanOpaqueBox(data, canvas.width, canvas.height) ?? box;
    }
  } catch {
    // tainted or unavailable canvas: keep the whole size
  }
  opaqueCache.set(canvas, box);
  return box;
}

/** Drawing position of a wall item (top left corner, world px). */
export function wallItemOrigin(item: WallVis, sprite: Sprite): { x: number; y: number } {
  if (item.on === 'south') {
    // over the low wall: centers the opaque content a little below the top of the south wall
    const bounds = opaqueBounds(sprite.canvas);
    const top = item.baseY - TILE;
    return { x: Math.round(item.cx - (bounds.x + bounds.w / 2)), y: Math.round(top + SOUTH_ITEM_DROP - (bounds.y + bounds.h / 2)) };
  }
  return { x: Math.round(item.cx - sprite.ax), y: Math.round(item.baseY - sprite.ay) };
}

/** Sprites of a wall item of the given kind (null when the art fails or has no canvas). */
// quality-allow: positional signature called by renderer.component.ts and lighting-sunbeams.component.ts (converted separately)
export function wallSprites(
  art: ArtModule,
  kind: FurnitureKind,
  variant: string | undefined,
  state: number,
  seed: number,
): FurnitureSprites | null {
  try {
    const sprites = art.furnitureSprites(kind, variant, state, { seed });
    return sprites && sprites.base?.canvas ? sprites : null;
  } catch {
    return null;
  }
}
