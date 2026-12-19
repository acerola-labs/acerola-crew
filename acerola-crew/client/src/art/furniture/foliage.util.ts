// Plant parts (pure): pots, leaf blobs, big leaves and blades.
import type { Rect } from '../api.type';
import { shade, type Ramp } from '../core/color/color.module';
import type { PixelBuf } from '../core/pixbuf/pixbuf.module';
import { MATERIALS } from './materials.data';
import { rngOf, type Rng } from './random.util';

const FOLIAGE_SALT = 3;
/** Share of the ellipse (squared, normalised) a bubble centre may sit in. */
const FOLIAGE_FILL_LIMIT = 0.82;

/** Elliptical area of a plant canopy: centre and radii. */
export interface CanopyShape {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** A leaf bubble: centre (x, y) and radius. */
type Bubble = readonly [number, number, number];

/** Scatters jittered leaf bubbles inside the canopy ellipse, top to bottom. */
function planBubbles(shape: CanopyShape, rnd: Rng): Bubble[] {
  const { cx, cy, rx: radiusX, ry: radiusY } = shape;
  const bubbles: Bubble[] = [];
  const bubbleRadius = Math.max(1.6, Math.min(radiusX, radiusY) * 0.55);
  for (let gridY = -radiusY + bubbleRadius * 0.6; gridY <= radiusY - bubbleRadius * 0.4; gridY += bubbleRadius * 1.05) {
    for (let gridX = -radiusX + bubbleRadius * 0.6; gridX <= radiusX - bubbleRadius * 0.4; gridX += bubbleRadius * 1.15) {
      const jitterX = gridX + (rnd() - 0.5) * bubbleRadius * 0.7;
      const jitterY = gridY + (rnd() - 0.5) * bubbleRadius * 0.6;
      if ((jitterX / radiusX) ** 2 + (jitterY / radiusY) ** 2 > FOLIAGE_FILL_LIMIT) continue;
      bubbles.push([cx + jitterX, cy + jitterY, bubbleRadius * (0.85 + rnd() * 0.35)]);
    }
  }
  return bubbles.sort((first, second) => first[1] - second[1]);
}

/** Base tone of a bubble: darker towards the bottom, lighter at the top left. */
function bubbleBody(bubble: Bubble, shape: CanopyShape, mat: Ramp): string {
  const low = (bubble[1] - shape.cy) / shape.ry; // -1 top .. 1 bottom
  const left = (shape.cx - bubble[0]) / shape.rx;
  if (low > 0.35) return mat.dk;
  return low > -0.2 || left < -0.4 ? mat.base : mat.lt;
}

/** Colour of one bubble pixel: rim light at the top left, shade at the bottom right. */
function bubblePixel(body: string, mat: Ramp, offset: { dx: number; dy: number; dist: number }): string {
  const { dx, dy, dist } = offset;
  if (dist > 0.4 && dx + dy * 1.3 < -0.75) return body === mat.lt ? mat.hi : body === mat.base ? mat.lt : mat.base;
  if (dist > 0.5 && dx * 0.4 + dy > 0.7) return body === mat.lt ? mat.base : mat.dd;
  return body;
}

/** Paints one leaf bubble with its light rim and shaded underside. */
function paintBubble(buf: PixelBuf, bubble: Bubble, shape: CanopyShape, mat: Ramp): void {
  const [bubbleX, bubbleY, radius] = bubble;
  const body = bubbleBody(bubble, shape, mat);
  for (let y = Math.floor(bubbleY - radius); y <= Math.ceil(bubbleY + radius); y++) {
    for (let x = Math.floor(bubbleX - radius); x <= Math.ceil(bubbleX + radius); x++) {
      const dx = (x + 0.5 - bubbleX) / radius;
      const dy = (y + 0.5 - bubbleY) / (radius * 0.9);
      const dist = dx * dx + dy * dy;
      if (dist <= 1) buf.set(x, y, bubblePixel(body, mat, { dx, dy, dist }));
    }
  }
}

/**
 * Canopy of foliage in "bubbles" (tileset style): a dark background mass and leaf bubbles drawn from top
 * to bottom, each with a light rim at the top left and a shadow at the bottom right. The lower bubbles
 * are darker, which gives volume.
 */
export function foliage(buf: PixelBuf, shape: CanopyShape, mat: Ramp, seed: number): void {
  const rnd = rngOf(seed, FOLIAGE_SALT);
  buf.ellipse(shape.cx, shape.cy + 0.5, shape.rx, shape.ry, mat.dd);
  for (const bubble of planBubbles(shape, rnd)) paintBubble(buf, bubble, shape, mat);
}

/** A leaf running from (fromX, fromY) to its tip (toX, toY), with its maximum width. */
export interface LeafSpec {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  width: number;
}

/** Cut style of a big leaf: Swiss-cheese notches, pinnate leaflets or none. */
export type LeafCuts = 'monstera' | 'pinnate' | 'none';

/** A leaf axis: origin, length, unit vector along the leaf and its normal. */
interface LeafAxis {
  fromX: number;
  fromY: number;
  length: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
}

/** Notch positions along a big leaf: (t along the leaf, side). */
type CutList = readonly (readonly [number, number])[];

const PINNATE_SPACING = 1.2;
const MONSTERA_CUTS: CutList = [
  [0.42, 1],
  [0.6, -1],
  [0.76, 1],
];

/** Alternating notches along the whole blade, like a palm frond. */
function pinnateCuts(length: number): CutList {
  return Array.from(
    { length: Math.floor(length / PINNATE_SPACING) },
    (_, i) => [0.18 + (i * PINNATE_SPACING) / length, i % 2 ? 1 : -1] as const,
  ).filter(([progress]) => progress < 0.95);
}

const CUT_LISTS: Readonly<Record<Exclude<LeafCuts, 'none'>, (length: number) => CutList>> = {
  monstera: () => MONSTERA_CUTS,
  pinnate: pinnateCuts,
};

function leafAxis(spec: LeafSpec): LeafAxis {
  const length = Math.hypot(spec.toX - spec.fromX, spec.toY - spec.fromY);
  const unitX = (spec.toX - spec.fromX) / length;
  const unitY = (spec.toY - spec.fromY) / length;
  return { fromX: spec.fromX, fromY: spec.fromY, length, ux: unitX, uy: unitY, nx: -unitY, ny: unitX };
}

/** Half-width of a big leaf at position t (0 = base, 1 = tip). */
function leafHalfWidth(spec: LeafSpec, progress: number): number {
  return (spec.width / 2) * Math.sin(Math.PI * Math.pow(Math.min(1, progress), 0.7));
}

/** Paints the leaf body grown by `grow` pixels, colouring each cross-section pixel with `color`. */
function paintLeafBody(
  buf: PixelBuf,
  spec: LeafSpec,
  axis: LeafAxis,
  paint: { grow: number; color: (k: number) => string; tip: string },
): void {
  const { fromX, fromY, length, ux: unitX, uy: unitY, nx: normalX, ny: normalY } = axis;
  const steps = Math.ceil(length * 3);
  for (let i = 0; i <= steps; i++) {
    const progress = i / steps;
    const w = leafHalfWidth(spec, progress) + paint.grow;
    for (let k = -w; k <= w; k += 0.4) {
      buf.set(
        Math.round(fromX + unitX * length * progress + normalX * k),
        Math.round(fromY + unitY * length * progress + normalY * k),
        paint.color(k),
      );
    }
  }
  if (paint.grow > 0) buf.set(Math.round(spec.toX + unitX * paint.grow), Math.round(spec.toY + unitY * paint.grow), paint.tip);
}

/** Cuts (or darkens) the notches along the leaf. */
function paintLeafCuts(buf: PixelBuf, spec: LeafSpec, axis: LeafAxis, options: { cuts: Exclude<LeafCuts, 'none'>; mat: Ramp }): void {
  const { fromX, fromY, length, ux: unitX, uy: unitY, nx: normalX, ny: normalY } = axis;
  for (const [progress, side] of CUT_LISTS[options.cuts](length)) {
    const w = leafHalfWidth(spec, progress);
    for (let k = w * 0.35; k <= w + 0.5; k += 0.4) {
      const x = Math.round(fromX + unitX * length * (progress + 0.04) + normalX * k * side);
      const y = Math.round(fromY + unitY * length * (progress + 0.04) + normalY * k * side);
      if (options.cuts === 'pinnate') buf.clear(x, y);
      else buf.set(x, y, options.mat.dd);
    }
  }
}

/**
 * Big leaf from (fromX, fromY) to the tip (toX, toY). Before filling it draws a dark ring (border) to
 * separate overlapping leaves. `cuts`: 'monstera' (3 wide notches) or 'pinnate' (leaflets: alternating
 * notches along the whole blade, like a palm frond).
 */
export function bigLeaf(buf: PixelBuf, spec: LeafSpec, mat: Ramp, cuts: LeafCuts = 'monstera'): void {
  const axis = leafAxis(spec);
  const { fromX, fromY, length, ux: unitX, uy: unitY, nx: normalX, ny: normalY } = axis;
  paintLeafBody(buf, spec, axis, { grow: 0.9, color: () => mat.dd, tip: mat.dd });
  paintLeafBody(buf, spec, axis, { grow: 0, color: (k) => (normalX * k + normalY * k < 0 ? mat.lt : mat.base), tip: mat.dd });
  buf.line(
    Math.round(fromX),
    Math.round(fromY),
    Math.round(fromX + unitX * length * 0.92),
    Math.round(fromY + unitY * length * 0.92),
    mat.dk,
  );
  const veinHalfWidth = -leafHalfWidth(spec, 0.3) * 0.5;
  buf.set(
    Math.round(fromX + unitX * length * 0.3 + normalX * veinHalfWidth),
    Math.round(fromY + unitY * length * 0.3 + normalY * veinHalfWidth),
    mat.hi,
  );
  if (cuts !== 'none') paintLeafCuts(buf, spec, axis, { cuts, mat });
}

/** Elongated leaf blade from (fromX, fromY) to the tip (toX, toY), with a central vein. */
export function leafBlade(buf: PixelBuf, spec: LeafSpec, mat: Ramp, light: boolean): void {
  const { fromX, fromY, toX, toY, width } = spec;
  const length = Math.hypot(toX - fromX, toY - fromY);
  const steps = Math.ceil(length * 2);
  const normalX = -(toY - fromY) / length;
  const normalY = (toX - fromX) / length;
  for (let i = 0; i <= steps; i++) {
    const progress = i / steps;
    const w = width * Math.sin(Math.PI * Math.min(1, progress * 1.15)) * 0.5;
    const pointX = fromX + (toX - fromX) * progress;
    const pointY = fromY + (toY - fromY) * progress;
    for (let k = -w; k <= w; k += 0.5)
      buf.set(Math.round(pointX + normalX * k), Math.round(pointY + normalY * k), k < 0 === light ? mat.lt : mat.base);
  }
  buf.line(fromX, fromY, Math.round(fromX + (toX - fromX) * 0.85), Math.round(fromY + (toY - fromY) * 0.85), mat.dk);
}

/** Ceramic or terracotta pot (rim on top, tapered body); (x, y) is the top left corner. */
export function pot(buf: PixelBuf, area: Rect, mat: Ramp = MATERIALS.terracotta): void {
  const { x, y, w, h } = area;
  buf.rect(x, y, w, 2, mat.lt);
  buf.hline(x, x + w - 1, y, mat.hi);
  buf.hline(x + 1, x + w - 2, y + 1, shade(mat.dd, -0.1));
  for (let i = 2; i < h; i++) {
    const inset = i >= h - 2 ? 1 : 0;
    buf.hline(x + inset, x + w - 1 - inset, y + i, mat.base);
    buf.set(x + inset, y + i, mat.lt);
    buf.set(x + w - 1 - inset, y + i, mat.dk);
    if (i === h - 1) buf.hline(x + inset, x + w - 1 - inset, y + i, mat.dk);
  }
}
