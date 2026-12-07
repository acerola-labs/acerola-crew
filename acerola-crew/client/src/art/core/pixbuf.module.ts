// Pure RGBA pixel buffer (no DOM): all the art is composed here and only turned into a canvas at the very end. That lets sprites be
// generated (and tested) in Node, lets outlines be traced without getImageData, and keeps the drawing deterministic.
import { parseColor, type RGBA } from './color.module';
import { blendOver, blendUnder, pixelIndex } from './pixbuf-blend.util';
import { outlineSolidPixels, type PixelRegion } from './pixbuf-outline.util';

/** Palette of an ASCII template: character -> color (a missing or undefined entry draws nothing). */
export type Palette = Readonly<Record<string, string | undefined>>;

/** Default contact shadow: a dark gray-blue at low opacity, denser (by this factor) in the core of the ellipse. */
const SHADOW_COLOR = '#1c2034';
const SHADOW_ALPHA = 0.22;
const SHADOW_CORE_BOOST = 1.35;
/** Squared distance (0 = center, 1 = edge) under which a shadow pixel belongs to the dense core. */
const SHADOW_CORE_DISTANCE = 0.45;
const CHANNELS = 4;

/** An ellipse by its center and radii (half pixels allowed). */
interface Ellipse {
  cx: number;
  cy: number;
  radiusX: number;
  radiusY: number;
}

/** Visits every pixel whose center falls inside the ellipse, with its squared normalized distance from the center (0..1). */
function forEachInEllipse(ellipse: Ellipse, visit: (x: number, y: number, distance: number) => void): void {
  const { cx, cy, radiusX, radiusY } = ellipse;
  for (let y = Math.floor(cy - radiusY); y <= Math.ceil(cy + radiusY); y++) {
    for (let x = Math.floor(cx - radiusX); x <= Math.ceil(cx + radiusX); x++) {
      const normalizedX = (x + 0.5 - cx) / radiusX;
      const normalizedY = (y + 0.5 - cy) / radiusY;
      const distance = normalizedX * normalizedX + normalizedY * normalizedY;
      if (distance <= 1) visit(x, y, distance);
    }
  }
}

/** An RGBA pixel buffer with the drawing primitives the pixel art is built from. */
export class PixelBuf {
  /** The RGBA bytes, row by row. */
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  /**
   * Drawing origin: every painting operation (set, rect, stamp, draw, shadow...) adds (ox, oy). Global operations (outline,
   * bounds, crop) use absolute coordinates.
   */
  ox = 0;
  oy = 0;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * CHANNELS);
  }

  /** Whether the absolute coordinates fall inside the buffer. */
  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  /** Alpha (0-255) of the pixel at (x, y) relative to the origin; 0 outside the buffer. */
  alpha(x: number, y: number): number {
    const absoluteX = x + this.ox;
    const absoluteY = y + this.oy;
    if (!this.inside(absoluteX, absoluteY)) return 0;
    return this.data[pixelIndex(absoluteX, absoluteY, this.w) + 3];
  }

  /** Paints one pixel; colors with alpha < 1 are composed on top (source-over). */
  set(x: number, y: number, color: string | undefined): void {
    if (!color) return;
    const absoluteX = Math.floor(x) + this.ox;
    const absoluteY = Math.floor(y) + this.oy;
    if (!this.inside(absoluteX, absoluteY)) return;
    blendOver(this.data, pixelIndex(absoluteX, absoluteY, this.w), parseColor(color));
  }

  /** Fast write of an already converted opaque color (no parsing, no blending); honors the origin. */
  put(x: number, y: number, color: RGBA): void {
    const absoluteX = x + this.ox;
    const absoluteY = y + this.oy;
    if (!this.inside(absoluteX, absoluteY)) return;
    this.data.set(color, pixelIndex(absoluteX, absoluteY, this.w));
  }

  /** Paints UNDER what is already there (destination-over); used for contact shadows. */
  under(x: number, y: number, color: string): void {
    const absoluteX = Math.floor(x) + this.ox;
    const absoluteY = Math.floor(y) + this.oy;
    if (!this.inside(absoluteX, absoluteY)) return;
    blendUnder(this.data, pixelIndex(absoluteX, absoluteY, this.w), parseColor(color));
  }

  /** Makes the pixel at (x, y) fully transparent. */
  clear(x: number, y: number): void {
    const absoluteX = x + this.ox;
    const absoluteY = y + this.oy;
    if (!this.inside(absoluteX, absoluteY)) return;
    const index = pixelIndex(absoluteX, absoluteY, this.w);
    this.data.fill(0, index, index + CHANNELS);
  }

  /** Makes a rectangle fully transparent. */
  clearRect(x: number, y: number, w: number, h: number): void {
    for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) this.clear(col, row);
  }

  /** Fills a rectangle. */
  // quality-allow: mirrors CanvasRenderingContext2D.fillRect (x, y, w, h) plus the color; used by every furniture builder
  rect(x: number, y: number, w: number, h: number, color: string | undefined): void {
    if (!color || w <= 0 || h <= 0) return;
    for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) this.set(col, row, color);
  }

  /** Horizontal line from startX to endX, both inclusive. */
  hline(startX: number, endX: number, y: number, color: string | undefined): void {
    const first = Math.min(startX, endX);
    const last = Math.max(startX, endX);
    for (let x = first; x <= last; x++) this.set(x, y, color);
  }

  /** Vertical line from startY to endY, both inclusive. */
  vline(x: number, startY: number, endY: number, color: string | undefined): void {
    const first = Math.min(startY, endY);
    const last = Math.max(startY, endY);
    for (let y = first; y <= last; y++) this.set(x, y, color);
  }

  /** Bresenham line, with an optional square brush of `size` px. */
  // quality-allow: a line is two points plus color and brush size; shared by every furniture builder, callers pass them positionally
  line(fromX: number, fromY: number, toX: number, toY: number, color: string | undefined, size = 1): void {
    let x = Math.round(fromX);
    let y = Math.round(fromY);
    const endX = Math.round(toX);
    const endY = Math.round(toY);
    const dx = Math.abs(endX - x);
    const dy = -Math.abs(endY - y);
    const stepX = x < endX ? 1 : -1;
    const stepY = y < endY ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      if (size <= 1) this.set(x, y, color);
      else this.rect(x, y, size, size, color);
      if (x === endX && y === endY) break;
      const doubled = 2 * error;
      if (doubled >= dy) {
        error += dy;
        x += stepX;
      }
      if (doubled <= dx) {
        error += dx;
        y += stepY;
      }
    }
  }

  /** Filled ellipse with center (cx, cy) and radii radiusX, radiusY (half pixels allowed). */
  // quality-allow: an ellipse is center, two radii and a color; shared by every furniture builder, callers pass them positionally
  ellipse(cx: number, cy: number, radiusX: number, radiusY: number, color: string | undefined): void {
    if (!color) return;
    forEachInEllipse({ cx, cy, radiusX, radiusY }, (x, y) => this.set(x, y, color));
  }

  /** Contact shadow (ellipse) composed under the sprite; the core of the ellipse is denser than its rim. */
  // quality-allow: an ellipse is center and two radii, plus the optional color and alpha; callers pass them positionally
  shadow(cx: number, cy: number, radiusX: number, radiusY: number, color = SHADOW_COLOR, alpha = SHADOW_ALPHA): void {
    const [red, green, blue] = parseColor(color);
    const rim = `rgba(${red},${green},${blue},${alpha})`;
    const core = `rgba(${red},${green},${blue},${Math.min(1, alpha * SHADOW_CORE_BOOST)})`;
    forEachInEllipse({ cx, cy, radiusX, radiusY }, (x, y, distance) => this.under(x, y, distance < SHADOW_CORE_DISTANCE ? core : rim));
  }

  /**
   * Stamps an ASCII template: each character is looked up in the palette; '.' and ' ' (or characters not in the palette) are
   * skipped. `flip` mirrors it horizontally inside the template width.
   */
  // quality-allow: rows, position, palette and flip mirror the template format; shared by every furniture builder
  stamp(rows: readonly string[], x: number, y: number, palette: Palette, flip = false): void {
    for (let row = 0; row < rows.length; row++) {
      const text = rows[row];
      for (let col = 0; col < text.length; col++) {
        const char = text[col];
        if (char === '.' || char === ' ') continue;
        const color = palette[char];
        if (!color) continue;
        this.set(x + (flip ? text.length - 1 - col : col), y + row, color);
      }
    }
  }

  /** Draws another buffer on top of this one (with alpha), optionally mirrored. */
  draw(source: PixelBuf, dx: number, dy: number, flip = false): void {
    for (let y = 0; y < source.h; y++) {
      for (let x = 0; x < source.w; x++) {
        const sourceIndex = pixelIndex(x, y, source.w);
        if (!source.data[sourceIndex + 3]) continue;
        const targetX = dx + this.ox + (flip ? source.w - 1 - x : x);
        const targetY = dy + this.oy + y;
        if (!this.inside(targetX, targetY)) continue;
        blendOver(this.data, pixelIndex(targetX, targetY, this.w), source.data, sourceIndex);
      }
    }
  }

  /** A horizontally mirrored copy of the whole buffer. */
  flipped(): PixelBuf {
    const mirrored = new PixelBuf(this.w, this.h);
    mirrored.draw(this, 0, 0, true);
    return mirrored;
  }

  /** Cuts a region (absolute coordinates) out into a new buffer. */
  crop(x: number, y: number, w: number, h: number): PixelBuf {
    const cut = new PixelBuf(w, h);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        if (!this.inside(x + col, y + row)) continue;
        const from = pixelIndex(x + col, y + row, this.w);
        cut.data.set(this.data.subarray(from, from + CHANNELS), pixelIndex(col, row, w));
      }
    }
    return cut;
  }

  /**
   * Automatic 1px outline (4-neighborhood) around the opaque pixels: a dark version of the darkest neighboring color, pulled
   * towards the standard gray-blue (never pure black). `only` limits it to a region (absolute x, y, w, h).
   */
  outline(only?: PixelRegion): void {
    outlineSolidPixels(this, only);
  }

  /** Bounding box of the visible pixels (absolute coordinates), or null when the buffer is empty. */
  bounds(): PixelRegion | null {
    let minX = this.w;
    let minY = this.h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.data[pixelIndex(x, y, this.w) + 3] === 0) continue;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  /** How many pixels are visible (alpha > 0). */
  countOpaque(): number {
    let count = 0;
    for (let i = 3; i < this.data.length; i += CHANNELS) if (this.data[i]) count++;
    return count;
  }
}
