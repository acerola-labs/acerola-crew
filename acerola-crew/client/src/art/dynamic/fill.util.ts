// Drawing primitives shared by every animated drawing (screens, board, window view, clock): a clipped rectangle painter and a few
// tiny deterministic math helpers. Rules: only fillRect with integer coordinates (cheap), no getImageData, no canvas creation.
import type { Rect } from '../api.type';

/** The 2D drawing context the animated drawings paint on. */
export type Ctx = CanvasRenderingContext2D;

/** Active clip rectangle: every fill is limited to it (screens never spill out of their frame). */
let clipX0 = -Infinity;
let clipY0 = -Infinity;
let clipX1 = Infinity;
let clipY1 = Infinity;

/** Limits every following fill to the given rectangle. */
export function clipTo(x: number, y: number, w: number, h: number): void {
  clipX0 = x;
  clipY0 = y;
  clipX1 = x + w;
  clipY1 = y + h;
}

/** A brush over one context: `pen.ink(color).rect(x, y, w, h)` paints a rectangle clipped to the active clip area. */
export class Pen {
  private color = '';

  constructor(private readonly ctx: Ctx) {}

  /** Sets the color of the next rectangles and returns the pen for chaining. */
  ink(color: string): this {
    this.color = color;
    return this;
  }

  /** Fills a rectangle with the current color, cut to the clip area (nothing is painted when it falls outside). */
  rect(x: number, y: number, w: number, h: number): void {
    const left = Math.max(x, clipX0);
    const top = Math.max(y, clipY0);
    const right = Math.min(x + w, clipX1);
    const bottom = Math.min(y + h, clipY1);
    if (right <= left || bottom <= top) return;
    this.ctx.fillStyle = this.color;
    this.ctx.fillRect(left, top, right - left, bottom - top);
  }
}

/** Fast deterministic integer hash of two integers (no allocation). */
export function h32(first: number, second = 0): number {
  let hash = (Math.imul(first | 0, 0x27d4eb2d) ^ Math.imul(second | 0, 0x165667b1)) >>> 0;
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  return hash >>> 0;
}

/** The fractional part of a number (always in [0, 1), also for negatives). */
export function frac(value: number): number {
  return value - Math.floor(value);
}

/** Triangle wave: bounces a position back and forth between 0 and `span`. */
export function bounce(value: number, span: number): number {
  const phase = frac(value / (span * 2)) * span * 2;
  return Math.floor(phase < span ? phase : span * 2 - phase);
}

/** The same rectangle with every field rounded to whole pixels. */
export function roundedRect(rect: Rect): Rect {
  return { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) };
}
