// What every drawing function of a character frame shares: the pixel buffer, the look, the colors and the rig.
import type { Appearance } from '../../../api.type';
import type { PixelBuf } from '../../../core/pixbuf/pixbuf.module';
import { HEAD_X, HEAD_Y, TORSO_TOP } from '../geometry.data';
import type { CharacterPalette } from '../palette.util';
import type { Point, Rig } from '../rig/rig.module';

/** Everything needed to draw one frame. The drawing functions only paint into `buf`; they never change the rig. */
export interface DrawContext {
  buf: PixelBuf;
  look: Appearance;
  colors: CharacterPalette;
  rig: Rig;
}

/** Paints one pixel at a position relative to some origin (see `brushAt`). */
export type Brush = (x: number, y: number, color: string) => void;

/** A brush whose (0, 0) is `origin`: lets a head part be written in head coordinates. */
export function brushAt(buf: PixelBuf, origin: Point): Brush {
  return (x, y, color) => buf.set(origin[0] + x, origin[1] + y, color);
}

/** Where the head grid starts on the sheet, with the lean, the body bounce and the head's own nod applied. */
export function headOrigin(rig: Rig): Point {
  return [HEAD_X + rig.leanX, HEAD_Y + rig.bodyDy + rig.headDy];
}

/** First row of the torso (and of the shoulders) with the body bounce applied. */
export function torsoTop(rig: Rig): number {
  return TORSO_TOP + rig.bodyDy;
}

/** Calls `paint` for every integer from `first` to `last`, both included. */
export function across(first: number, last: number, paint: (value: number) => void): void {
  for (let value = first; value <= last; value++) paint(value);
}
