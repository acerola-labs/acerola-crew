// Sofa and armchairs in their facing variants. Drawing coordinates = footprint (base at y = h*TILE).
import { ramp } from '../../core/color/color.module';
import { type BufFurniture, floorSheet } from '../../core/sprite.util';
import { contact } from '../faces.util';
import { backPanel, backSeat, cushion, darkLegs, legs, pillow, pillowTop, rollArm, SOFA } from './lounge-parts.util';

type SofaFacing = 'down' | 'up';
type ArmchairFacing = 'down' | 'up' | 'left' | 'right';

/** Sofa facing the camera: backrest with 3 cushions, seat with 3 cushions, front base, arms and pillows. */
function sofaDown(): BufFurniture {
  const sheet = floorSheet(3, 1, 14);
  const buf = sheet.buf;
  // Backrest with 3 cushions (facing the camera).
  buf.rect(5, -11, 38, 13, SOFA.dk);
  buf.hline(6, 41, -11, SOFA.base);
  for (let i = 0; i < 3; i++) cushion(buf, { x: 6 + i * 12, y: -10, w: 12, h: 11 }, SOFA, 2);
  buf.hline(6, 41, 1, SOFA.dd);
  // Seat with 3 cushions and a light front edge.
  for (let i = 0; i < 3; i++) cushion(buf, { x: 6 + i * 12, y: 2, w: 12, h: 7 }, ramp(SOFA.lt, 0.06), 4);
  // Front base and legs.
  buf.rect(5, 9, 38, 5, SOFA.dk);
  buf.hline(5, 42, 9, SOFA.base);
  buf.hline(5, 42, 13, SOFA.dd);
  legs(buf, [7, 39], 14);
  rollArm(buf, { x: 0, top: -5, w: 6, bottom: 13 });
  rollArm(buf, { x: 42, top: -5, w: 6, bottom: 13 });
  legs(buf, [1, 45], 14);
  pillow(buf, 7, -5);
  pillow(buf, 35, -5);
  buf.outline();
  contact(buf, { x: -1, y: 13, w: 50, h: 4 }, 0.24);
  return { base: sheet };
}

/**
 * Sofa seen from behind (whoever sits looks north): base = tall arms + seat strip + only the top of the
 * cushions; front = back of the backrest (a continuous panel, with no seat divisions).
 */
function sofaUp(): BufFurniture {
  const sheet = floorSheet(3, 1, 14);
  const buf = sheet.buf;
  backSeat(buf, 5, 42);
  pillowTop(buf, 8, -3);
  pillowTop(buf, 34, -3);
  rollArm(buf, { x: 0, top: -7, w: 6, bottom: 13 });
  rollArm(buf, { x: 42, top: -7, w: 6, bottom: 13 });
  buf.outline();
  contact(buf, { x: -1, y: 13, w: 50, h: 4 }, 0.24);
  const front = floorSheet(3, 1, 14);
  backPanel(front.buf, 0, 47);
  darkLegs(front.buf, [2, 23, 44], 14);
  front.buf.outline();
  return { base: sheet, front };
}

const SOFAS: Readonly<Record<SofaFacing, () => BufFurniture>> = { down: sofaDown, up: sofaUp };

/** Three-seat sofa facing 'down' (default, towards the camera) or 'up' (seen from behind). */
export function sofa(variant: string | undefined): BufFurniture {
  return SOFAS[variant === 'up' ? 'up' : 'down']();
}

/** Armchair facing the camera. */
function armchairDown(): BufFurniture {
  const sheet = floorSheet(1, 1, 14);
  const buf = sheet.buf;
  buf.rect(3, -10, 10, 12, SOFA.dk);
  cushion(buf, { x: 3, y: -9, w: 10, h: 10 }, SOFA, 2);
  cushion(buf, { x: 3, y: 2, w: 10, h: 7 }, ramp(SOFA.lt, 0.06), 4);
  buf.rect(3, 9, 10, 5, SOFA.dk);
  buf.hline(3, 12, 9, SOFA.base);
  rollArm(buf, { x: 0, top: -4, w: 4, bottom: 13 });
  rollArm(buf, { x: 12, top: -4, w: 4, bottom: 13 });
  legs(buf, [1, 13], 14);
  buf.outline();
  contact(buf, { x: -1, y: 13, w: 18, h: 4 }, 0.24);
  return { base: sheet };
}

/** Armchair seen from behind: same reading as the sofa (tall arms, seat behind the backrest, continuous back). */
function armchairUp(): BufFurniture {
  const sheet = floorSheet(1, 1, 14);
  const buf = sheet.buf;
  backSeat(buf, 3, 12);
  rollArm(buf, { x: 0, top: -6, w: 4, bottom: 13 });
  rollArm(buf, { x: 12, top: -6, w: 4, bottom: 13 });
  buf.outline();
  contact(buf, { x: -1, y: 13, w: 18, h: 4 }, 0.24);
  const front = floorSheet(1, 1, 14);
  backPanel(front.buf, 0, 15);
  darkLegs(front.buf, [1, 13], 14);
  front.buf.outline();
  return { base: sheet, front };
}

/** Side-facing armchair: backrest on the side opposite to where it looks, low arm in front. */
function armchairSide(facing: 'left' | 'right'): BufFurniture {
  const sheet = floorSheet(1, 1, 14);
  const buf = sheet.buf;
  const backX = facing === 'left' ? 11 : 0;
  cushion(buf, { x: 1, y: 2, w: 14, h: 8 }, ramp(SOFA.lt, 0.06), 5);
  buf.rect(1, 9, 14, 5, SOFA.dk);
  buf.hline(1, 14, 9, SOFA.base);
  buf.rect(backX, -10, 5, 24, SOFA.base);
  buf.rect(backX, -10, 5, 2, SOFA.lt);
  buf.hline(backX + 1, backX + 3, -10, SOFA.hi);
  buf.vline(backX, -8, 13, SOFA.lt);
  buf.vline(backX + 4, -8, 13, SOFA.dk);
  buf.clear(backX, -10);
  buf.clear(backX + 4, -10);
  buf.hline(backX, backX + 4, 13, SOFA.dd);
  legs(buf, [1, 13], 14);
  buf.outline();
  contact(buf, { x: -1, y: 13, w: 18, h: 4 }, 0.24);
  return { base: sheet };
}

const ARMCHAIRS: Readonly<Record<ArmchairFacing, () => BufFurniture>> = {
  down: armchairDown,
  up: armchairUp,
  left: () => armchairSide('left'),
  right: () => armchairSide('right'),
};

/** Armchair facing 'down' (default), 'up', 'left' or 'right'. */
export function armchair(variant: string | undefined): BufFurniture {
  const facing = variant ?? 'down';
  return ARMCHAIRS[facing === 'down' || facing === 'up' || facing === 'left' ? facing : 'right']();
}
