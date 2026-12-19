// Restroom: toilet stall (with an occupied and a vacant state) and sink.
// Drawing coordinates = footprint (base at y = h*TILE).
import { ramp } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, type BufSprite, floorSheet } from '../../core/sprite.util';
import { contact, frontFace, topFace, underRect } from '../faces.util';

const STALL_PANEL = ramp('#a9c4cf', 0.06);
const STALL_RAIL = ramp('#c3cad4', 0.06);

/** Stall interior: floor shadow and the toilet at the back, plus toilet paper on the left divider. */
function drawStallInterior(buf: PixelBuf): void {
  const porcelain = ramp('#f6f6f3', 0.045);
  buf.rect(11, -7, 10, 6, porcelain.base);
  buf.hline(11, 20, -7, porcelain.hi);
  buf.hline(11, 20, -2, porcelain.dk);
  buf.rect(14, -6, 4, 1, '#c9ced6');
  buf.ellipse(16, 3, 5.5, 4, porcelain.dk);
  buf.ellipse(16, 2.5, 5, 3.6, porcelain.lt);
  buf.ellipse(16, 3, 3, 2.2, '#cfd8e0');
  buf.ellipse(16, 3.2, 2, 1.4, '#a9c9de');
  // Toilet paper on the left divider.
  buf.rect(3, 2, 3, 3, '#ffffff');
  buf.set(5, 4, '#d9dde3');
  buf.vline(3, 2, 4, '#9aa2ae');
}

/** Side dividers (top seen from above, from y=-22 to the front). */
function drawStallDividers(buf: PixelBuf): void {
  for (const x of [0, 29]) {
    buf.rect(x, -22, 3, 34, STALL_PANEL.base);
    buf.vline(x, -22, 11, STALL_PANEL.lt);
    buf.vline(x + 2, -22, 11, STALL_PANEL.dk);
    buf.hline(x, x + 2, -22, STALL_RAIL.hi);
  }
}

/** Closed door of an occupied stall. */
function drawClosedDoor(buf: PixelBuf): void {
  buf.rect(7, 12, 18, 17, STALL_PANEL.lt);
  buf.vline(7, 12, 28, STALL_PANEL.dk);
  buf.vline(24, 12, 28, STALL_PANEL.dd);
  buf.hline(7, 24, 12, STALL_PANEL.hi);
  buf.rect(21, 18, 2, 3, '#5a6070');
  buf.rect(21, 15, 2, 2, '#e05a5a');
}

/** Slightly open door of a vacant stall: dark gap on the right and a narrow leaf in perspective. */
function drawAjarDoor(buf: PixelBuf): void {
  buf.rect(19, 12, 6, 17, '#3a4250');
  buf.rect(20, 13, 4, 15, '#5a6577');
  buf.rect(7, 12, 12, 17, STALL_PANEL.lt);
  buf.vline(7, 12, 28, STALL_PANEL.dk);
  buf.vline(18, 12, 28, STALL_PANEL.dk);
  buf.hline(7, 18, 12, STALL_PANEL.hi);
  buf.rect(16, 18, 2, 3, '#5a6070');
  buf.rect(21, 15, 2, 2, '#5fd07a');
}

/** Front layer of the stall: panel with a door (covers the interior). */
function stallFront(occupied: boolean): BufSprite {
  const front = floorSheet(2, 2, 26, 3, 4);
  const buf = front.buf;
  buf.rect(0, 10, 32, 20, STALL_PANEL.base);
  buf.rect(0, 9, 32, 2, STALL_RAIL.lt);
  buf.hline(0, 31, 9, STALL_RAIL.hi);
  buf.vline(0, 11, 29, STALL_PANEL.lt);
  buf.vline(31, 11, 29, STALL_PANEL.dk);
  buf.hline(0, 31, 29, STALL_PANEL.dk);
  // Metal feet (lower gap).
  for (const x of [1, 30]) buf.rect(x, 30, 1, 2, '#9aa2ae');
  if (occupied) drawClosedDoor(buf);
  else drawAjarDoor(buf);
  buf.outline();
  return front;
}

/** Two by two tile toilet stall; state >= 1 means occupied (closed door). */
export function toiletStall(state: number): BufFurniture {
  const sheet = floorSheet(2, 2, 26, 3, 4);
  const buf = sheet.buf;
  drawStallInterior(buf);
  drawStallDividers(buf);
  buf.outline();
  underRect(buf, { x: 2, y: 0, w: 28, h: 12 }, 'rgba(30,34,52,0.12)');
  return { base: sheet, front: stallFront(state >= 1) };
}

/** Bathroom sink with a cabinet, a porcelain basin and a soap dispenser. */
export function sink(): BufFurniture {
  const sheet = floorSheet(1, 1, 10);
  const buf = sheet.buf;
  const cab = ramp('#e9e8e4', 0.05);
  frontFace(buf, { x: 1, y: 4, w: 14, h: 12 }, cab);
  buf.vline(7, 5, 14, cab.dd);
  buf.vline(8, 5, 14, cab.lt);
  buf.rect(5, 8, 1, 3, '#9aa2ae');
  buf.rect(10, 8, 1, 3, '#9aa2ae');
  topFace(buf, { x: 0, y: -3, w: 16, h: 7 }, ramp('#d7dbe1', 0.04));
  // Porcelain basin.
  buf.ellipse(8, 0.5, 5, 2.6, '#f8f8f6');
  buf.ellipse(8, 0.8, 4, 1.8, '#dfe5ea');
  buf.set(8, 1, '#7d8592');
  // Faucet and soap dispenser.
  buf.rect(7, -5, 2, 3, '#c3cad4');
  buf.set(7, -5, '#ffffff');
  buf.hline(7, 9, -6, '#d3d8df');
  buf.rect(12, -4, 2, 3, '#f2c14e');
  buf.set(12, -5, '#5a6070');
  buf.outline();
  contact(buf, { x: 0, y: 14, w: 16, h: 3 }, 0.2);
  return { base: sheet };
}
