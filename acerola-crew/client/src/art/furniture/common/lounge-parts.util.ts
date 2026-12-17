// Lounge furniture parts: upholstery, pillows, arms, legs and the back panel shared by sofas and armchairs.
// Drawing coordinates = footprint (base at y = h*TILE).
import { mix, ramp, type Ramp, shade } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import type { Rect } from '../../api.type';

// ------------------------------------------------------------------ lounge

/** Upholstery ramp of the sofa and armchairs. */
export const SOFA = ramp('#5b7fbd', 0.07);
/** Ramp of the orange throw pillows. */
export const PILLOW = ramp('#ee8d3e', 0.07);

/** Throw pillow seen from the front; (x, y) is its top left corner. */
export function pillow(buf: PixelBuf, x: number, y: number): void {
  buf.rect(x, y, 6, 5, PILLOW.base);
  buf.hline(x + 1, x + 4, y, PILLOW.hi);
  buf.vline(x, y + 1, y + 3, PILLOW.lt);
  buf.vline(x + 5, y + 1, y + 4, PILLOW.dk);
  buf.hline(x + 1, x + 5, y + 4, PILLOW.dk);
  buf.set(x + 2, y + 2, PILLOW.dk);
}

/** Upholstered cushion (rectangle with rounded corners, lit top and shaded bottom). */
export function cushion(buf: PixelBuf, area: Rect, mat: Ramp, top = 1): void {
  const { x, y, w, h } = area;
  buf.rect(x, y, w, h, mat.base);
  buf.rect(x, y, w, top, mat.lt);
  buf.hline(x + 1, x + w - 2, y, mat.hi);
  buf.hline(x, x + w - 1, y + h - 1, mat.dk);
  buf.vline(x + w - 1, y + 1, y + h - 1, mat.dk);
  buf.vline(x, y + 1, y + h - 2, mat.lt);
  buf.set(x, y, mat.base);
  buf.set(x + w - 1, y, mat.dk);
  buf.set(x, y + h - 1, mat.dk);
}

/** Rolled arm of the sofa/armchair (rounded top + front face). */
/** Position of a rolled arm: left column, top row, width and bottom row. */
export interface RollArmSpec {
  x: number;
  top: number;
  w: number;
  bottom: number;
}

/** Rolled sofa/armchair arm (rounded top + front face). */
export function rollArm(buf: PixelBuf, arm: RollArmSpec): void {
  const { x, top, w, bottom } = arm;
  buf.rect(x, top + 2, w, bottom - top - 2, SOFA.base);
  buf.rect(x, top, w, 3, SOFA.lt);
  buf.hline(x + 1, x + w - 2, top, SOFA.hi);
  buf.hline(x, x + w - 1, top + 3, SOFA.dk);
  buf.vline(x, top + 3, bottom, SOFA.lt);
  buf.vline(x + w - 1, top + 1, bottom, SOFA.dk);
  buf.hline(x, x + w - 1, bottom, SOFA.dd);
  buf.clear(x, top);
  buf.clear(x + w - 1, top);
}

/** Wooden sofa legs (2x2 each) at the given columns. */
export function legs(buf: PixelBuf, columns: readonly number[], y: number): void {
  for (const x of columns) {
    buf.rect(x, y, 2, 2, '#5a4232');
    buf.set(x, y, '#7a5a42');
  }
}

/** Seat strip seen behind the backrest (light top, darker back edge). */
export function backSeat(buf: PixelBuf, fromX: number, toX: number): void {
  const seat = ramp(SOFA.lt, 0.06);
  buf.rect(fromX, -3, toX - fromX + 1, 5, seat.base);
  buf.hline(fromX, toX, -3, SOFA.base);
  buf.hline(fromX, toX, -2, seat.lt);
}

/** Only the top of the pillow, showing above the backrest. */
export function pillowTop(buf: PixelBuf, x: number, y: number): void {
  buf.rect(x, y, 6, 4, PILLOW.base);
  buf.hline(x + 1, x + 4, y, PILLOW.hi);
  buf.vline(x, y + 1, y + 3, PILLOW.lt);
  buf.vline(x + 5, y + 1, y + 3, PILLOW.dk);
  buf.set(x, y, PILLOW.lt);
  buf.set(x + 5, y, PILLOW.dk);
}

/**
 * Back of the backrest (seen from behind): a continuous panel in 2 tones darker than the seat, with a
 * rounded top edge (light roll + dark piping), shaded sides and a darker base.
 * It occupies y = 1..13 of the footprint (covers the torso of whoever sits; the head stays visible).
 */
export function backPanel(buf: PixelBuf, fromX: number, toX: number): void {
  const back = SOFA.dk;
  const deep = SOFA.dd;
  // Rounded top roll.
  buf.hline(fromX + 3, toX - 3, 1, SOFA.lt);
  buf.hline(fromX + 1, toX - 1, 2, SOFA.base);
  buf.hline(fromX + 4, fromX + 9, 2, SOFA.lt);
  buf.hline(fromX, toX, 3, SOFA.base);
  buf.set(fromX + 2, 1, SOFA.base);
  buf.set(toX - 2, 1, SOFA.base);
  // Piping under the roll and a smooth back face.
  buf.hline(fromX, toX, 4, deep);
  buf.rect(fromX, 5, toX - fromX + 1, 7, back);
  // Slight curvature: the top of the face catches a little more light.
  buf.hline(fromX, toX, 5, mix(back, SOFA.base, 0.45));
  buf.hline(fromX, toX, 6, mix(back, SOFA.base, 0.2));
  buf.vline(fromX, 4, 12, SOFA.base);
  buf.vline(toX, 3, 12, deep);
  // Darker base (shadow under the upholstery).
  buf.hline(fromX, toX, 12, deep);
  buf.hline(fromX, toX, 13, shade(deep, -0.05));
}

/** Dark legs (seen from behind). */
export function darkLegs(buf: PixelBuf, columns: readonly number[], y: number): void {
  for (const x of columns) {
    buf.rect(x, y, 2, 2, '#3b2d24');
    buf.set(x, y, '#54402f');
  }
}
