import { TILE } from '../../../art/api.type';
import { BUILDING_H, COL_W } from '../../constants.data';
import type { ExteriorLayout } from '../../layout/exterior.module';

/** Strength of the darkening at the very edge of the drawn area (0..1). */
export const VIGNETTE_ALPHA = 0.2;
/** Colour the grass fades to at the edge: the lawn "outside" the drawn area. */
export const VIGNETTE_TONE = { r: 18, g: 40, b: 26 } as const;
/** The tone of the edge as a CSS colour. */
export const VIGNETTE_EDGE = `rgba(${VIGNETTE_TONE.r},${VIGNETTE_TONE.g},${VIGNETTE_TONE.b},${VIGNETTE_ALPHA})`;

/** Smooth 0..1 ramp between `start` and `end`. */
function smoothstep(start: number, end: number, value: number): number {
  const ratio = Math.max(0, Math.min(1, (value - start) / Math.max(1e-6, end - start)));
  return ratio * ratio * (3 - 2 * ratio);
}

/** Where the fade starts and ends on each side of one axis (distances from the building edge, in tiles). */
interface AxisFade {
  /** Size of the building along the axis. */
  extent: number;
  lowStart: number;
  lowEnd: number;
  highStart: number;
  highEnd: number;
}

/** Fade (0..1) of a tile centre: 0 beside the building, 1 at the edge of the drawn area. */
function axisFade(value: number, fade: AxisFade): number {
  if (value < 0) return smoothstep(fade.lowStart, fade.lowEnd, -value);
  if (value > fade.extent) return smoothstep(fade.highStart, fade.highEnd, value - fade.extent);
  return 0;
}

/** The two axes of the fade for a building `cols` columns wide inside the layout bounds. */
function fadesFor(bounds: ExteriorLayout['bounds'], cols: number): { across: AxisFade; down: AxisFade } {
  const width = cols * COL_W;
  return {
    across: { extent: width, lowStart: 6, lowEnd: -bounds.x, highStart: 6, highEnd: bounds.x + bounds.w - width },
    down: { extent: BUILDING_H, lowStart: 5, lowEnd: -bounds.y, highStart: 12, highEnd: bounds.y + bounds.h - BUILDING_H },
  };
}

/** A one-pixel-per-tile mask whose alpha is the vignette; enlarged with smoothing it becomes a soft gradient. */
function vignetteMask(bounds: ExteriorLayout['bounds'], cols: number): HTMLCanvasElement {
  const { across, down } = fadesFor(bounds, cols);
  const mask = document.createElement('canvas');
  mask.width = bounds.w;
  mask.height = bounds.h;
  const maskCtx = mask.getContext('2d')!;
  const image = maskCtx.createImageData(bounds.w, bounds.h);
  for (let row = 0; row < bounds.h; row++) {
    for (let column = 0; column < bounds.w; column++) {
      const fadeX = axisFade(bounds.x + column + 0.5, across);
      const fadeY = axisFade(bounds.y + row + 0.5, down);
      const i = (row * bounds.w + column) * 4;
      image.data[i] = VIGNETTE_TONE.r;
      image.data[i + 1] = VIGNETTE_TONE.g;
      image.data[i + 2] = VIGNETTE_TONE.b;
      image.data[i + 3] = Math.round(Math.max(fadeX, fadeY) * VIGNETTE_ALPHA * 255);
    }
  }
  maskCtx.putImageData(image, 0, 0);
  return mask;
}

/**
 * Edges slightly darker with the distance to the building, reaching the "outside" grass tone exactly at the border of the
 * drawn area. Does nothing when the canvas cannot be read.
 */
export function paintVignette(ctx: CanvasRenderingContext2D, exterior: ExteriorLayout, cols: number): void {
  const bounds = exterior.bounds;
  try {
    const mask = vignetteMask(bounds, cols);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(mask, bounds.x * TILE, bounds.y * TILE, bounds.w * TILE, bounds.h * TILE);
    ctx.imageSmoothingEnabled = false;
  } catch {
    // no vignette
  }
}
