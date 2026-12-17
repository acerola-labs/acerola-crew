// Office glass partitions: running east-west ('h'), north-south ('v') and the end post ('end').
// Drawing coordinates = footprint (0,0 at the top left; base at y = h*TILE).
import { mix, ramp } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, floorSheet } from '../../core/sprite.util';
import { contact, frontFace, topFace, underRect } from '../faces.util';

type PartitionKind = 'h' | 'v' | 'end';

const PARTITION_WALL = ramp('#f1f1ee', 0.045);
const PARTITION_METAL = ramp('#c3cad4', 0.06);
const PARTITION_COLUMN_COLORS = ['#aab2be', '#fbfbf9', '#f0f0ec', '#dce9f3', 'rgba(130,190,230,0.75)', '#e1e1dc', '#d0d0cb', '#9aa2ae'];

/**
 * Runs north-south: from above we see a uniform strip (white top of the half wall with the glass and the
 * rail in the middle). No automatic outline, so the segments join without a seam.
 */
function drawVerticalPartition(buf: PixelBuf): void {
  PARTITION_COLUMN_COLORS.forEach((color, i) => buf.vline(4 + i, -16, 15, color));
  for (let y = -16; y < 16; y += 7) buf.set(8, y, 'rgba(255,255,255,0.8)');
  underRect(buf, { x: 12, y: -16, w: 2, h: 32 }, 'rgba(30,34,52,0.12)');
}

/** End post: aluminium column on the white base of the half wall. */
function drawPartitionEnd(buf: PixelBuf): void {
  const wall = PARTITION_WALL;
  const metal = PARTITION_METAL;
  topFace(buf, { x: 4, y: 3, w: 8, h: 4 }, wall);
  frontFace(buf, { x: 4, y: 7, w: 8, h: 9 }, wall);
  buf.hline(4, 11, 13, mix(wall.dk, '#9aa2ae', 0.5));
  buf.rect(6, -18, 4, 22, metal.base);
  buf.vline(6, -18, 3, metal.hi);
  buf.vline(9, -18, 3, metal.dk);
  buf.hline(6, 9, -18, metal.hi);
  buf.outline();
  contact(buf, { x: 3, y: 13, w: 10, h: 4 }, 0.2);
}

/** Glass pane with a soft diagonal reflection per module, a shine on top and a mullion. */
function paintHorizontalGlass(buf: PixelBuf): void {
  buf.rect(0, -14, 16, 20, 'rgba(172,214,238,0.34)');
  buf.rect(0, -14, 16, 3, 'rgba(255,255,255,0.22)');
  for (let i = 0; i < 20; i++) {
    const x = 13 - Math.floor(i * 0.6);
    buf.set(x, -14 + i, 'rgba(255,255,255,0.3)');
    buf.set(x - 2, -14 + i, 'rgba(255,255,255,0.14)');
  }
  buf.vline(0, -14, 5, 'rgba(195,202,212,0.85)');
  buf.hline(0, 15, 5, 'rgba(120,150,175,0.35)');
}

/** Runs east-west: white half wall plus bluish glass with a reflection. */
function drawHorizontalPartition(buf: PixelBuf): void {
  const wall = PARTITION_WALL;
  const metal = PARTITION_METAL;
  // The glass area is opaque during the outline (mask) so it gets no border on the inside.
  buf.rect(0, -14, 16, 20, '#000000');
  buf.rect(0, -17, 16, 3, metal.lt);
  buf.hline(0, 15, -17, metal.hi);
  buf.hline(0, 15, -15, metal.dk);
  topFace(buf, { x: 0, y: 6, w: 16, h: 3 }, wall);
  frontFace(buf, { x: 0, y: 9, w: 16, h: 7 }, wall);
  buf.hline(0, 15, 14, mix(wall.dk, '#9aa2ae', 0.5));
  buf.outline();
  buf.clearRect(0, -14, 16, 20);
  paintHorizontalGlass(buf);
  // Remove the side outline so segments are continuous.
  for (let y = 0; y < buf.h; y++) {
    buf.clear(-1, y - buf.oy);
    buf.clear(16, y - buf.oy);
  }
  contact(buf, { x: 0, y: 14, w: 16, h: 3 }, 0.16);
}

const PARTITION_DRAWERS: Readonly<Record<PartitionKind, (buf: PixelBuf) => void>> = {
  v: drawVerticalPartition,
  end: drawPartitionEnd,
  h: drawHorizontalPartition,
};

/** Glass partition (one tile): 'h' (default), 'v' or 'end'. */
export function glassPartition(variant: string | undefined): BufFurniture {
  const sheet = floorSheet(1, 1, 22, 2);
  PARTITION_DRAWERS[variant === 'v' || variant === 'end' ? variant : 'h'](sheet.buf);
  return { base: sheet };
}
