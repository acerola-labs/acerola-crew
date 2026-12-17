// Reception: reception desk and waiting bench.
// Drawing coordinates = footprint (base at y = h*TILE).
import { ramp } from '../../core/color/color.module';
import { type BufFurniture, floorSheet } from '../../core/sprite.util';
import { MATERIALS } from '../materials.data';
import { contact, frontFace, topFace, woodGrain } from '../faces.util';
import { papers } from '../desk-items.util';
import { monitorBack } from '../screens.util';
import { foliage, pot } from '../foliage.util';

// ------------------------------------------------------------------ reception

/** Three-tile reception desk with a monitor, a plant, a bell and leaflets. */
export function receptionDesk(seed: number): BufFurniture {
  const sheet = floorSheet(3, 1, 16);
  const buf = sheet.buf;
  const wood = MATERIALS.oak;
  const stone = ramp('#efede8', 0.04);
  // Work area (behind) with a monitor seen from behind and a plant.
  topFace(buf, { x: 1, y: -10, w: 46, h: 6 }, MATERIALS.white);
  monitorBack(buf, { x: 8, y: -15, w: 13, h: 7 });
  pot(buf, { x: 38, y: -13, w: 5, h: 4 }, MATERIALS.ceramic);
  foliage(buf, { cx: 40.5, cy: -16, rx: 3.5, ry: 3 }, MATERIALS.leaf, seed + 1);
  // Front counter with an accent stripe.
  frontFace(buf, { x: 0, y: -2, w: 48, h: 18 }, wood);
  woodGrain(buf, { x: 1, y: -1, w: 46, h: 14 }, { mat: wood, seed: seed, vertical: true });
  buf.rect(0, 5, 48, 3, '#3f7fd8');
  buf.hline(0, 47, 5, '#6aa0ec');
  buf.hline(0, 47, 7, '#2d62b3');
  buf.rect(0, 14, 48, 2, wood.dd);
  // Top (service shelf).
  topFace(buf, { x: -1, y: -6, w: 50, h: 5 }, stone);
  buf.hline(-1, 48, -2, stone.dk);
  // Bell, leaflets and pen.
  buf.rect(30, -6, 4, 2, '#d9a42e');
  buf.set(31, -7, '#f2c14e');
  buf.set(32, -7, '#f2c14e');
  papers(buf, { x: 4, y: -5, w: 7, h: 3 });
  buf.line(14, -4, 18, -5, '#3a3f4b');
  buf.outline();
  contact(buf, { x: -1, y: 13, w: 50, h: 4 }, 0.24);
  return { base: sheet };
}

/** Two-tile wooden bench with a metal frame. */
export function bench(): BufFurniture {
  const sheet = floorSheet(2, 1, 10);
  const buf = sheet.buf;
  const w = MATERIALS.oak;
  const frame = '#3a3f4b';
  // Metal frame.
  for (const x of [2, 29]) {
    buf.vline(x, -6, 15, frame);
    buf.vline(x + 1, 8, 15, '#5a6070');
  }
  buf.hline(2, 30, 13, frame);
  // Slatted backrest.
  for (const y of [-6, -3]) {
    buf.rect(1, y, 30, 2, w.base);
    buf.hline(1, 30, y, w.lt);
  }
  // Slatted seat.
  for (const y of [2, 5]) {
    buf.rect(0, y, 32, 3, w.lt);
    buf.hline(0, 31, y, w.hi);
    buf.hline(0, 31, y + 2, w.dk);
  }
  buf.rect(0, 8, 32, 1, w.dd);
  buf.outline();
  contact(buf, { x: 0, y: 13, w: 32, h: 3 }, 0.22);
  return { base: sheet };
}
