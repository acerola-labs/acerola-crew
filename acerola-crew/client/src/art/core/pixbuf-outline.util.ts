// Automatic 1px outline around the opaque pixels of an RGBA buffer.
import { outlineFor, parseColor } from './color.module';
import { pixelIndex } from './pixbuf-blend.util';

/** A pixel counts as "solid" (it gets outlined) from this alpha up. */
const SOLID_ALPHA = 160;
const MAX_BYTE = 255;
/** Perceptual weights used to find the darkest neighbor. */
const LUMA_RED = 0.3;
const LUMA_GREEN = 0.59;
const LUMA_BLUE = 0.11;
/** 4-neighborhood, in the order ties are resolved (the first of equally dark neighbors wins). */
const NEIGHBORS: readonly (readonly [number, number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
];

/** A raw RGBA image: its bytes and size. */
export interface PixelImage {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

/** A rectangle in absolute buffer coordinates. */
export interface PixelRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

function isSolid(snapshot: Uint8ClampedArray, image: PixelImage, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < image.w && y < image.h && snapshot[pixelIndex(x, y, image.w) + 3] >= SOLID_ALPHA;
}

/** Index of the darkest solid 4-neighbor of (x, y) in the snapshot, or -1 when it has none. */
function darkestSolidNeighbor(snapshot: Uint8ClampedArray, image: PixelImage, x: number, y: number): number {
  let best = -1;
  let bestLuma = 1e9;
  for (const [dx, dy] of NEIGHBORS) {
    if (!isSolid(snapshot, image, x + dx, y + dy)) continue;
    const index = pixelIndex(x + dx, y + dy, image.w);
    const luma = snapshot[index] * LUMA_RED + snapshot[index + 1] * LUMA_GREEN + snapshot[index + 2] * LUMA_BLUE;
    if (luma < bestLuma) {
      bestLuma = luma;
      best = index;
    }
  }
  return best;
}

/**
 * Draws a 1px outline (4-neighborhood) around the solid pixels: the outline takes a dark version of the darkest neighboring color,
 * pulled towards the standard gray-blue (never pure black). `region` limits it to an area (absolute coordinates).
 */
export function outlineSolidPixels(image: PixelImage, region?: PixelRegion): void {
  const snapshot = image.data.slice();
  const startX = region ? Math.max(0, region.x) : 0;
  const startY = region ? Math.max(0, region.y) : 0;
  const endX = region ? Math.min(image.w, region.x + region.w) : image.w;
  const endY = region ? Math.min(image.h, region.y + region.h) : image.h;
  for (let y = startY; y < endY; y++) {
    for (let x = startX; x < endX; x++) {
      const index = pixelIndex(x, y, image.w);
      if (snapshot[index + 3] >= SOLID_ALPHA) continue;
      const neighbor = darkestSolidNeighbor(snapshot, image, x, y);
      if (neighbor < 0) continue;
      const [red, green, blue] = parseColor(outlineFor(snapshot[neighbor], snapshot[neighbor + 1], snapshot[neighbor + 2]));
      image.data[index] = red;
      image.data[index + 1] = green;
      image.data[index + 2] = blue;
      image.data[index + 3] = MAX_BYTE;
    }
  }
}
