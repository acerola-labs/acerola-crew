// Pieces for drawing procedural exterior sprites: a canvas factory, a per-pixel painter, a round canopy and a ground shadow.
// Shared by the everyday props (props.component.ts) and the seasonal ones (seasonal-props.module.ts).

/** A drawn prop: its canvas and the anchor (the base point of the prop) inside it. */
export interface PropSprite {
  canvas: HTMLCanvasElement;
  ax: number;
  ay: number;
}

/** A new canvas of the given size, with smoothing off (pixel art), and its 2D context. */
export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

/** Red, green and blue (0-255) of a `#rrggbb` color. */
export function hex(color: string): [number, number, number] {
  const value = parseInt(color.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Bytes per pixel in ImageData (red, green, blue, alpha). */
const CHANNELS = 4;
const ALPHA_OFFSET = 3;
const OPAQUE = 255;

/** Per-pixel painter (ImageData) for organic shapes. */
export class Painter {
  readonly data: ImageData;
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly w: number,
    readonly h: number,
  ) {
    // Starts from what is already drawn (e.g. the shadow) so putImageData does not erase it.
    this.data = ctx.getImageData(0, 0, w, h);
  }

  private outside(x: number, y: number): boolean {
    return x < 0 || y < 0 || x >= this.w || y >= this.h;
  }

  /** Paints one pixel (ignored outside the canvas). */
  set(x: number, y: number, color: string, alpha = OPAQUE): void {
    if (this.outside(x, y)) return;
    const [red, green, blue] = hex(color);
    const offset = (y * this.w + x) * CHANNELS;
    this.data.data[offset] = red;
    this.data.data[offset + 1] = green;
    this.data.data[offset + 2] = blue;
    this.data.data[offset + ALPHA_OFFSET] = alpha;
  }

  /** The alpha of a pixel (0 outside the canvas). */
  alpha(x: number, y: number): number {
    if (this.outside(x, y)) return 0;
    return this.data.data[(y * this.w + x) * CHANNELS + ALPHA_OFFSET];
  }

  /** Writes the painted pixels to the canvas. */
  flush(): void {
    this.ctx.putImageData(this.data, 0, 0);
  }
}

/** A flat ground shadow: an ellipse centered at (cx, cy). */
export interface ShadowSpec {
  cx: number;
  cy: number;
  radiusX: number;
  radiusY: number;
  /** Opacity (default 0.22). */
  alpha?: number;
}

/** Color of the ground shadows (a cool dark blue); only the opacity varies. */
const SHADOW_RGB = '28,36,52';
const DEFAULT_SHADOW_ALPHA = 0.22;

/** Draws a ground shadow, one pixel row at a time so it stays crisp. */
export function drawShadow(ctx: CanvasRenderingContext2D, shadow: ShadowSpec): void {
  const { cx, cy, radiusX, radiusY, alpha = DEFAULT_SHADOW_ALPHA } = shadow;
  ctx.fillStyle = `rgba(${SHADOW_RGB},${alpha})`;
  for (let y = -radiusY; y <= radiusY; y++) {
    const half = Math.round(radiusX * Math.sqrt(Math.max(0, 1 - (y * y) / (radiusY * radiusY))));
    ctx.fillRect(cx - half, cy + y, half * 2, 1);
  }
}

/** Positional form of drawShadow, still used by props.component.ts. */
// quality-allow: positional signature kept for props.component.ts (outside this batch); remove once it uses drawShadow
export function shadowEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radiusX: number,
  radiusY: number,
  alpha = DEFAULT_SHADOW_ALPHA,
): void {
  drawShadow(ctx, { cx, cy, radiusX, radiusY, alpha });
}

/** A round canopy: where it is centered, how big, and the foliage tones (dark to light) and outline color. */
export interface CanopySpec {
  cx: number;
  cy: number;
  radius: number;
  /** Four tones, from the shaded to the lit side. */
  tones: string[];
  outline: string;
}

/** One circle of the canopy. */
interface Blob {
  cx: number;
  cy: number;
  radius: number;
}

/** Smaller circles scattered around the main one to make the canopy lumpy. */
const EXTRA_BLOBS = 4;
/** Lumps sit on a slightly flattened circle (they spread less vertically). */
const BLOB_VERTICAL_SQUASH = 0.8;
/** How far the pixel scan reaches beyond the radius, horizontally and vertically. */
const SCAN_REACH_X = 1.8;
const SCAN_REACH_Y = 1.6;
/** Lighting thresholds that pick the tone: the more of them a pixel's light exceeds, the lighter its tone. */
const LIGHT_THRESHOLDS = [-0.5, 0.05, 0.55];

/** The main circle plus a few random smaller ones around it. */
function canopyBlobs(rng: () => number, spec: CanopySpec): Blob[] {
  const { cx, cy, radius } = spec;
  const blobs: Blob[] = [{ cx, cy, radius }];
  for (let i = 0; i < EXTRA_BLOBS; i++) {
    const angle = rng() * Math.PI * 2;
    const distance = radius * (0.35 + rng() * 0.35);
    blobs.push({
      cx: cx + Math.cos(angle) * distance,
      cy: cy + Math.sin(angle) * distance * BLOB_VERTICAL_SQUASH,
      radius: radius * (0.55 + rng() * 0.25),
    });
  }
  return blobs;
}

/** Index of the tone a pixel with this much light gets: how many of the (ascending) thresholds its light exceeds, 0 = shaded. */
export function toneIndexOf(light: number, thresholds: readonly number[]): number {
  return thresholds.filter((threshold) => light > threshold).length;
}

/** A round canopy: a union of circles, lit from the top left. */
export function paintCanopy(painter: Painter, rng: () => number, spec: CanopySpec): void {
  const { cx, cy, radius, tones, outline } = spec;
  const blobs = canopyBlobs(rng, spec);
  const inside = (x: number, y: number) => blobs.some((blob) => (x - blob.cx) ** 2 + (y - blob.cy) ** 2 <= blob.radius * blob.radius);
  const isEdge = (x: number, y: number) =>
    !inside(x - 0.5, y + 0.5) || !inside(x + 1.5, y + 0.5) || !inside(x + 0.5, y - 0.5) || !inside(x + 0.5, y + 1.5);
  const left = Math.floor(cx - radius * SCAN_REACH_X);
  const right = Math.ceil(cx + radius * SCAN_REACH_X);
  const top = Math.floor(cy - radius * SCAN_REACH_Y);
  const bottom = Math.ceil(cy + radius * SCAN_REACH_Y);
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (!inside(x + 0.5, y + 0.5)) continue;
      if (isEdge(x, y)) {
        painter.set(x, y, outline);
        continue;
      }
      // Light: lighter at the top left; noise makes the "leaves".
      const light = -((x - cx) / radius) * 0.45 - ((y - cy) / radius) * 0.75 + (rng() - 0.5) * 0.55;
      painter.set(x, y, tones[toneIndexOf(light, LIGHT_THRESHOLDS)]);
    }
  }
}

/** Positional form of paintCanopy, still used by props.component.ts. */
// quality-allow: positional signature kept for props.component.ts (outside this batch); remove once it uses paintCanopy
export function canopy(
  painter: Painter,
  rng: () => number,
  cx: number,
  cy: number,
  radius: number,
  tones: string[],
  outline: string,
): void {
  paintCanopy(painter, rng, { cx, cy, radius, tones, outline });
}
