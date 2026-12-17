// Pantry seating: cafe table and cafe chairs.
// Drawing coordinates = footprint (base at y = h*TILE).
import { ramp } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, floorSheet } from '../../core/sprite.util';
import type { Rect } from '../../api.type';
import { contact } from '../faces.util';

/** Round cafe table with a small flower vase. */
export function cafeTable(): BufFurniture {
  const sheet = floorSheet(1, 1, 4);
  const buf = sheet.buf;
  buf.ellipse(8, 14.5, 3.5, 1.3, '#3a3f4b');
  buf.rect(7, 7, 2, 7, '#4a505c');
  buf.vline(7, 7, 13, '#6b7282');
  const tabletop = ramp('#f2efe8', 0.05);
  buf.ellipse(8, 5.5, 7, 3.5, tabletop.dk);
  buf.ellipse(8, 4.8, 7, 3.2, tabletop.lt);
  buf.set(4, 3, tabletop.hi);
  buf.set(5, 3, tabletop.hi);
  // Small vase with a flower.
  buf.rect(7, 2, 2, 2, '#8fc8f0');
  buf.set(7, 1, '#4cae6a');
  buf.set(8, 0, '#f26d8a');
  buf.set(8, 1, '#4cae6a');
  buf.outline();
  contact(buf, { x: 3, y: 13, w: 10, h: 3 }, 0.22);
  return { base: sheet };
}

const CAFE_SEAT = ramp('#e0a84a', 0.07);

type CafeChairFacing = 'up' | 'down' | 'left' | 'right';

const CAFE_LEG = '#3a3f4b';

/** Chair legs, drawn first so the seat covers their tops. */
function drawCafeLegs(buf: PixelBuf): void {
  for (const x of [4, 11]) buf.vline(x, 9, 15, CAFE_LEG);
  for (const x of [5, 10]) buf.vline(x, 9, 13, '#5a6070');
}

function drawCafeSeat(buf: PixelBuf): void {
  buf.rect(3, 5, 10, 4, CAFE_SEAT.lt);
  buf.hline(3, 12, 5, CAFE_SEAT.hi);
  buf.hline(3, 12, 8, CAFE_SEAT.dk);
  buf.hline(3, 12, 9, CAFE_SEAT.dd);
}

/** Backrest panel of a cafe chair. */
function drawCafeBackrest(buf: PixelBuf, area: Rect): void {
  const { x, y, w, h } = area;
  buf.rect(x, y, w, h, CAFE_SEAT.base);
  buf.hline(x, x + w - 1, y, CAFE_SEAT.hi);
  buf.vline(x, y, y + h - 1, CAFE_SEAT.lt);
  buf.vline(x + w - 1, y, y + h - 1, CAFE_SEAT.dk);
}

/** Chair facing the camera: backrest at the top, seat in front. */
function cafeChairDown(): BufFurniture {
  const sheet = floorSheet(1, 1, 10);
  const buf = sheet.buf;
  drawCafeLegs(buf);
  for (const x of [4, 11]) buf.vline(x, -3, 5, CAFE_LEG);
  drawCafeBackrest(buf, { x: 3, y: -6, w: 10, h: 5 });
  drawCafeSeat(buf);
  buf.outline();
  contact(buf, { x: 2, y: 13, w: 12, h: 3 }, 0.2);
  return { base: sheet };
}

/** Chair seen from behind: seat in the base layer, backrest in the front layer. */
function cafeChairUp(): BufFurniture {
  const sheet = floorSheet(1, 1, 10);
  drawCafeLegs(sheet.buf);
  drawCafeSeat(sheet.buf);
  sheet.buf.outline();
  const front = floorSheet(1, 1, 10);
  const frontBuf = front.buf;
  for (const x of [4, 11]) frontBuf.vline(x, 6, 10, CAFE_LEG);
  frontBuf.rect(3, 3, 10, 5, CAFE_SEAT.base);
  frontBuf.hline(3, 12, 3, CAFE_SEAT.hi);
  frontBuf.hline(3, 12, 7, CAFE_SEAT.dk);
  frontBuf.vline(12, 3, 7, CAFE_SEAT.dk);
  frontBuf.outline();
  return { base: sheet, front };
}

/** Side-facing chair: the side backrest is on the side opposite to where it looks. */
function cafeChairSide(facing: 'left' | 'right'): BufFurniture {
  const sheet = floorSheet(1, 1, 10);
  const buf = sheet.buf;
  drawCafeLegs(buf);
  drawCafeSeat(buf);
  const backX = facing === 'left' ? 11 : 3;
  buf.vline(backX + 1, 0, 8, CAFE_LEG);
  drawCafeBackrest(buf, { x: backX, y: -6, w: 2, h: 12 });
  buf.outline();
  return { base: sheet };
}

const CAFE_CHAIRS: Readonly<Record<CafeChairFacing, () => BufFurniture>> = {
  down: cafeChairDown,
  up: cafeChairUp,
  left: () => cafeChairSide('left'),
  right: () => cafeChairSide('right'),
};

/** Cafe chair (seat) facing 'down' (default), 'up', 'left' or 'right'. */
export function cafeChair(variant: string | undefined): BufFurniture {
  const facing = variant ?? 'down';
  return CAFE_CHAIRS[facing === 'down' || facing === 'up' || facing === 'left' ? facing : 'right']();
}
