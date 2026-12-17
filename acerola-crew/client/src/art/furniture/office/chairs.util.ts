// Office chairs: swivel chair seen from behind (backrest in the front layer) and from the front.
// Drawing coordinates = footprint (0,0 at the top left; base at y = h*TILE).
import { ramp, type Ramp } from '../../core/color/color.module';
import { type BufFurniture, type BufSprite, floorSheet } from '../../core/sprite.util';
import { contact } from '../faces.util';

// ------------------------------------------------------------------ chairs

const CHAIR_COLORS: Readonly<Record<string, string>> = {
  black: '#41465a',
  blue: '#3f62a3',
  red: '#b44a4a',
  green: '#3f8a62',
  gray: '#8b929e',
};

function chairRamp(variant: string | undefined): Ramp {
  return ramp(CHAIR_COLORS[variant ?? 'black'] ?? CHAIR_COLORS.black, 0.07);
}

/** Star base with casters + piston. */
function starBase(buf: BufSprite['buf']): void {
  const metal = '#565d6b';
  const caster = '#23262e';
  buf.hline(3, 12, 13, metal);
  buf.hline(5, 10, 14, metal);
  buf.set(3, 13, '#6c7382');
  for (const [x, y] of [
    [2, 14],
    [13, 14],
    [4, 15],
    [11, 15],
  ] as const) {
    buf.set(x, y, caster);
    buf.set(x + (x < 8 ? 1 : -1), y, caster);
  }
  buf.rect(7, 9, 2, 4, '#a3aab6');
  buf.vline(8, 9, 12, '#7d8592');
}

/** Swivel office chair seen from behind: seat in the base layer, backrest in the front layer. */
export function officeChair(variant: string | undefined): BufFurniture {
  const chairMat = chairRamp(variant);
  // Base: seat seen from behind + star base (the backrest goes in `front`).
  const base = floorSheet(1, 1, 6);
  const buf = base.buf;
  starBase(buf);
  buf.rect(2, 4, 12, 6, chairMat.lt);
  buf.hline(3, 12, 4, chairMat.hi);
  buf.hline(2, 13, 8, chairMat.base);
  buf.hline(2, 13, 9, chairMat.dk);
  buf.set(2, 4, chairMat.base);
  buf.set(13, 4, chairMat.base);
  buf.outline();
  contact(buf, { x: 1, y: 13, w: 14, h: 3 }, 0.22);
  // Front: low, narrow backrest; it covers the lower back of whoever sits and leaves shoulders and arms visible.
  const front = floorSheet(1, 1, 6);
  const frontBuf = front.buf;
  frontBuf.rect(4, 7, 8, 6, chairMat.base);
  frontBuf.hline(5, 10, 6, chairMat.lt);
  frontBuf.hline(4, 11, 7, chairMat.lt);
  frontBuf.set(5, 7, chairMat.hi);
  frontBuf.set(6, 7, chairMat.hi);
  frontBuf.vline(4, 8, 11, chairMat.lt);
  frontBuf.vline(11, 7, 12, chairMat.dk);
  frontBuf.hline(5, 10, 9, chairMat.dk);
  frontBuf.hline(5, 10, 10, chairMat.dk);
  frontBuf.hline(4, 11, 12, chairMat.dd);
  frontBuf.rect(7, 13, 2, 1, '#4a505c');
  frontBuf.outline();
  return { base, front };
}

/** Swivel office chair facing the camera. */
export function officeChairFront(variant: string | undefined): BufFurniture {
  const chairMat = chairRamp(variant);
  const sheet = floorSheet(1, 1, 10);
  const buf = sheet.buf;
  starBase(buf);
  // Backrest to the north (facing the camera).
  buf.rect(3, -6, 10, 10, chairMat.base);
  buf.hline(4, 11, -7, chairMat.lt);
  buf.rect(4, -5, 8, 7, chairMat.lt);
  buf.hline(5, 10, -5, chairMat.hi);
  buf.vline(12, -6, 3, chairMat.dk);
  buf.hline(3, 12, 3, chairMat.dd);
  buf.rect(7, 4, 2, 2, '#4a505c');
  // Seat.
  buf.rect(2, 5, 12, 5, chairMat.lt);
  buf.hline(3, 12, 5, chairMat.hi);
  buf.hline(2, 13, 9, chairMat.dk);
  buf.hline(2, 13, 10, chairMat.dd);
  for (const x of [1, 13]) {
    buf.rect(x, 3, 2, 5, '#3a3f4b');
    buf.set(x, 3, '#5a6070');
  }
  buf.outline();
  contact(buf, { x: 1, y: 13, w: 14, h: 3 }, 0.22);
  return { base: sheet };
}
