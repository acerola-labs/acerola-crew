// Office fixtures: meeting table, stool, floor lamp and water cooler.
// Drawing coordinates = footprint (0,0 at the top left; base at y = h*TILE).
import { ramp } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, floorSheet, rectAt } from '../../core/sprite.util';
import { MATERIALS } from '../materials.data';
import { pick, rngOf } from '../random.util';
import { contact, frontFace, topFace, underRect, woodGrain } from '../faces.util';
import { mug, papers } from '../desk-items.util';
import { staticScreen } from '../screens.util';
import { MUG_COLORS } from './part-desk.util';

const WATER_GLASS = 'rgba(190,225,245,0.9)';

/** Table structure: panel legs, white top, centre wood strip and the speakerphone box. */
function drawMeetingTableBody(buf: PixelBuf, seed: number): void {
  const white = MATERIALS.white;
  // Panel legs at the ends.
  for (const x of [2, 43]) {
    buf.rect(x, 21, 3, 11, MATERIALS.steel.base);
    buf.vline(x, 21, 31, MATERIALS.steel.lt);
    buf.vline(x + 2, 21, 31, MATERIALS.steel.dk);
  }
  topFace(buf, { x: 0, y: -4, w: 48, h: 24 }, white);
  buf.hline(0, 47, 20, white.base);
  buf.hline(0, 47, 21, white.dk);
  // Centre wood strip.
  buf.rect(4, 2, 40, 10, MATERIALS.oak.lt);
  buf.hline(4, 43, 2, MATERIALS.oak.base);
  buf.hline(4, 43, 11, MATERIALS.oak.hi);
  woodGrain(buf, { x: 4, y: 3, w: 40, h: 8 }, { mat: MATERIALS.oak, seed: seed });
  // Power outlet / speakerphone box in the middle.
  buf.rect(21, 5, 6, 3, '#3a404d');
  buf.rect(22, 5, 4, 1, '#5a6070');
  buf.set(24, 6, '#5fd07a');
}

/** A laptop on the table: open and facing down (screen visible) or facing up (seen from behind). */
function drawMeetingLaptop(buf: PixelBuf, placement: { x: number; y: number; facing: 'up' | 'down'; seed: number }): void {
  const { x, y, facing, seed } = placement;
  if (facing === 'down') {
    buf.rect(x, y, 9, 5, '#3a404d');
    buf.hline(x, x + 8, y, '#4d5464');
    staticScreen(buf, { x: x + 1, y: y + 1, w: 7, h: 3 }, x < 20 ? 'ide' : 'sheet', seed + x);
    buf.rect(x - 1, y + 5, 11, 2, '#c9ced6');
    buf.hline(x - 1, x + 9, y + 6, '#9aa1ad');
    return;
  }
  buf.rect(x - 1, y, 11, 2, '#c9ced6');
  buf.rect(x, y + 2, 9, 4, '#aeb5c0');
  buf.hline(x, x + 8, y + 2, '#d6dbe2');
  buf.set(x + 4, y + 4, '#eef1f5');
}

/** Notebooks, papers, a mug and water glasses (they vary with the seed). */
function drawMeetingTableItems(buf: PixelBuf, seed: number): void {
  const rnd = rngOf(seed, 31);
  drawMeetingLaptop(buf, { x: 6, y: -3, facing: 'down', seed });
  drawMeetingLaptop(buf, { x: 32, y: 13, facing: 'up', seed });
  if (seed % 2 === 0) drawMeetingLaptop(buf, { x: 34, y: -3, facing: 'down', seed });
  else papers(buf, { x: 34, y: -1, w: 7, h: 5 });
  papers(buf, { x: 8, y: 14, w: 6, h: 4 });
  // Water glasses / mugs.
  mug(buf, 18, 14, pick(rnd, MUG_COLORS));
  buf.rect(29, -1, 2, 3, WATER_GLASS);
  buf.set(29, -1, '#ffffff');
  buf.rect(16, -2, 2, 3, WATER_GLASS);
  buf.set(16, -2, '#ffffff');
}

/** Three by two tile meeting table with laptops, papers and glasses. */
export function meetingTable(seed: number): BufFurniture {
  const sheet = floorSheet(3, 2, 10);
  const buf = sheet.buf;
  drawMeetingTableBody(buf, seed);
  drawMeetingTableItems(buf, seed);
  buf.outline();
  contact(buf, { x: -1, y: 28, w: 50, h: 5 }, 0.22);
  underRect(buf, { x: 4, y: 22, w: 40, h: 8 }, 'rgba(30,34,52,0.16)');
  return { base: sheet };
}

/** Round blue stool. */
export function stool(): BufFurniture {
  const sheet = floorSheet(1, 1, 2);
  const buf = sheet.buf;
  // Base and stem.
  buf.ellipse(8, 14.5, 4, 1.4, '#5b6272');
  buf.rect(7, 8, 2, 6, '#9aa1ad');
  buf.vline(8, 8, 13, '#737b89');
  buf.hline(5, 10, 11, '#9aa1ad');
  // Round seat.
  const seat = ramp('#3f7fd8', 0.07);
  buf.ellipse(8, 6, 5.5, 3, seat.dk);
  buf.ellipse(8, 5.4, 5.5, 2.6, seat.lt);
  buf.set(5, 4, seat.hi);
  buf.set(6, 4, seat.hi);
  buf.outline();
  contact(buf, { x: 3, y: 13, w: 10, h: 3 }, 0.22);
  return { base: sheet };
}

/** Floor lamp with a cream shade (a glow region marks the light). */
export function floorLamp(): BufFurniture {
  const sheet = floorSheet(1, 1, 26);
  const buf = sheet.buf;
  buf.ellipse(8, 14, 4, 1.5, '#3a3f4b');
  buf.hline(6, 9, 13, '#5a6070');
  buf.vline(8, -17, 13, '#4a505c');
  buf.vline(7, -17, 13, '#6b7282');
  // Cream fabric shade (light on).
  const lampshade = ramp('#f3e6c8', 0.05);
  for (let i = 0; i < 7; i++) {
    const half = 3 + Math.floor(i / 2);
    buf.hline(8 - half, 7 + half, -24 + i, i === 0 ? lampshade.hi : lampshade.lt);
    buf.set(8 - half, -24 + i, lampshade.hi);
    buf.set(7 + half, -24 + i, lampshade.dk);
  }
  buf.hline(3, 12, -17, lampshade.dk);
  buf.hline(5, 10, -16, '#fff6d8');
  buf.outline();
  contact(buf, { x: 3, y: 13, w: 10, h: 3 }, 0.22);
  sheet.rects = { glow: rectAt(sheet, 4, -20, 8, 6) };
  return { base: sheet };
}

/** Water cooler with a blue jug, taps and a cup holder. */
export function waterCooler(): BufFurniture {
  const sheet = floorSheet(1, 1, 20);
  const buf = sheet.buf;
  const body = ramp('#eceef1', 0.05);
  // Body.
  topFace(buf, { x: 3, y: -5, w: 10, h: 3 }, body);
  frontFace(buf, { x: 3, y: -2, w: 10, h: 18 }, body);
  buf.vline(3, -2, 15, body.hi);
  // Taps (hot/cold) and tray.
  buf.rect(5, 1, 2, 2, '#4a86d8');
  buf.rect(9, 1, 2, 2, '#e05a5a');
  buf.set(5, 1, '#8ab8f0');
  buf.set(9, 1, '#f08a8a');
  buf.rect(4, 5, 8, 2, '#c3c9d2');
  buf.hline(5, 10, 5, '#9aa2ae');
  // Lower door.
  buf.rect(4, 8, 8, 7, body.base);
  buf.hline(4, 11, 8, body.dk);
  buf.rect(10, 11, 1, 2, '#9aa2ae');
  // Translucent blue jug.
  const waterColor = 'rgba(92,170,240,0.78)';
  buf.rect(5, -6, 6, 1, '#5b8fd0');
  for (let y = -17; y <= -7; y++) {
    const narrow = y < -15 ? 1 : 0;
    buf.hline(4 + narrow, 11 - narrow, y, waterColor);
  }
  buf.rect(6, -19, 4, 2, '#3f74c0');
  buf.vline(5, -15, -8, 'rgba(255,255,255,0.65)');
  buf.vline(6, -14, -9, 'rgba(255,255,255,0.3)');
  buf.hline(5, 10, -12, 'rgba(60,120,200,0.6)');
  buf.vline(10, -15, -8, 'rgba(40,90,170,0.55)');
  // Side cup holder.
  buf.rect(13, -1, 2, 6, '#f4f6f8');
  buf.set(14, -1, '#c9ced6');
  buf.outline();
  contact(buf, { x: 1, y: 13, w: 14, h: 4 }, 0.22);
  return { base: sheet };
}
