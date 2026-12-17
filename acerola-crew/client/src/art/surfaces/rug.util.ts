// Decorative rugs (pure): dark border, light inner line, fringe on the short sides and a pattern in the field.
import { ramp, shade, type Ramp } from '../core/color/color.module';
import { PixelBuf } from '../core/pixbuf/pixbuf.module';

const FRINGE_COLOR = '#efe6d2';
/** The rug body starts one pixel in from the left, leaving room for the fringe. */
const BODY_LEFT = 1;

/** Where the rug body sits: its first and last columns, and its height. */
interface RugBody {
  left: number;
  right: number;
  height: number;
}

/** Chooses the color of one field pixel (x, y counted from the field's top-left corner). */
type FieldPattern = (material: Ramp, x: number, y: number) => string;

/** Diamonds in a repeating 8px lattice. */
const diamonds: FieldPattern = (material, x, y) => {
  const distance = (Math.abs(((x + 3) % 8) - 4) + Math.abs(((y + 3) % 8) - 4)) % 8;
  if (distance === 4) return material.base;
  return distance === 0 ? material.hi : material.lt;
};

/** Horizontal stripes every 6 rows. */
const stripes: FieldPattern = (material, x, y) => {
  if (y % 6 === 0) return material.base;
  return y % 6 === 3 ? shade(material.lt, 0.03) : material.lt;
};

/** Sparse dots. */
const dots: FieldPattern = (material, x, y) => ((x * 7 + y * 13) % 11 === 0 ? material.base : material.lt);

/** The field patterns; a rug picks one from its seed. */
const FIELD_PATTERNS: readonly FieldPattern[] = [diamonds, stripes, dots];

/** Fringe tufts on the short sides, 1px outside the body. */
function paintFringe(buf: PixelBuf, width: number, height: number): void {
  for (let y = 2; y < height - 2; y += 2) {
    buf.set(0, y, FRINGE_COLOR);
    buf.set(width - 1, y, FRINGE_COLOR);
  }
}

/** The dark body, the base color inside it and the light inner line. */
function paintBody(buf: PixelBuf, body: RugBody, material: Ramp): void {
  const { left, right, height } = body;
  buf.rect(left, 0, right - left + 1, height, material.dk);
  buf.rect(left + 1, 1, right - left - 1, height - 2, material.base);
  buf.rect(left + 2, 2, right - left - 3, 1, material.hi);
  buf.rect(left + 2, height - 3, right - left - 3, 1, material.hi);
  buf.rect(left + 2, 2, 1, height - 4, material.hi);
  buf.rect(right - 2, 2, 1, height - 4, material.hi);
}

/** The patterned field inside the inner line. */
function paintField(buf: PixelBuf, body: RugBody, material: Ramp, pattern: FieldPattern): void {
  const fieldLeft = body.left + 3;
  const fieldTop = 3;
  const fieldWidth = body.right - body.left - 5;
  const fieldHeight = body.height - 6;
  for (let y = 0; y < fieldHeight; y++) {
    for (let x = 0; x < fieldWidth; x++) buf.set(fieldLeft + x, fieldTop + y, pattern(material, x, y));
  }
}

/** Rounds the four corners of the body. */
function roundCorners(buf: PixelBuf, body: RugBody): void {
  const bottom = body.height - 1;
  for (const [cx, cy] of [
    [body.left, 0],
    [body.right, 0],
    [body.left, bottom],
    [body.right, bottom],
  ] as const)
    buf.clear(cx, cy);
}

/** Draws a rug of w x h pixels in the given color; the seed picks the field pattern (diamonds, stripes or dots). */
export function renderRug(w: number, h: number, color: string, seed: number): PixelBuf {
  const buf = new PixelBuf(w, h);
  const material = ramp(color, 0.06);
  const body: RugBody = { left: BODY_LEFT, right: w - 2, height: h };
  paintFringe(buf, w, h);
  paintBody(buf, body, material);
  paintField(buf, body, material, FIELD_PATTERNS[Math.abs(seed) % FIELD_PATTERNS.length]);
  roundCorners(buf, body);
  return buf;
}
