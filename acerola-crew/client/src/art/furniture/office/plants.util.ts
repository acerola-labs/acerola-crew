// Office plants: small pot plants (fern, succulent, flower) and tall ones (palm, ficus, monstera, bonsai).
// Drawing coordinates = footprint (0,0 at the top left; base at y = h*TILE).
import { ramp, type Ramp, shade } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, floorSheet } from '../../core/sprite.util';
import { MATERIALS } from '../materials.data';
import { pick, rngOf } from '../random.util';
import { contact, frontFace, topFace } from '../faces.util';
import { bigLeaf, foliage, leafBlade, pot } from '../foliage.util';

/** Soil strip at the top of a pot. */
const SOIL = '#5b4636';

type SmallPlantKind = 'fern' | 'succulent' | 'flower';

/** Succulent rosette: thick petals in layers on a bluish tone. */
function drawSucculent(buf: PixelBuf): void {
  pot(buf, { x: 4, y: 9, w: 8, h: 7 }, MATERIALS.ceramic);
  buf.rect(5, 9, 6, 1, SOIL);
  const green = ramp('#7fbf9f', 0.08);
  const petals: [number, number, number, number][] = [
    [3, 8, 6, 5],
    [13, 8, 10, 5],
    [5, 5, 7, 3],
    [11, 5, 9, 3],
    [8, 3, 8, 6],
    [4, 7, 8, 6],
    [12, 7, 8, 6],
  ];
  petals.forEach(([toX, toY, fromX, fromY], i) =>
    leafBlade(buf, { fromX: fromX, fromY: fromY + 2, toX: toX, toY: toY, width: 3 }, i < 2 ? ramp(green.dk, 0.08) : green, true),
  );
  buf.set(8, 5, green.hi);
  buf.set(7, 6, green.lt);
}

/** Flowering plant: leaves in a fan and five flowers whose colour depends on the seed. */
function drawFlower(buf: PixelBuf, seed: number): void {
  pot(buf, { x: 4, y: 9, w: 8, h: 7 }, MATERIALS.terracotta);
  buf.rect(5, 9, 6, 1, SOIL);
  const green = MATERIALS.leaf;
  for (const [toX, toY] of [
    [2, 6],
    [14, 5],
    [5, 2],
    [11, 2],
    [8, 4],
  ] as const)
    leafBlade(buf, { fromX: 8, fromY: 9, toX: toX, toY: toY, width: 3 }, green, toX < 8);
  const petals = pick(rngOf(seed, 5), ['#f26d8a', '#f2c14e', '#ffffff', '#b07ae8']);
  for (const [x, y] of [
    [4, 1],
    [10, 0],
    [7, 3],
    [12, 4],
    [3, 5],
  ] as const) {
    buf.set(x, y, petals);
    buf.set(x + 1, y, shade(petals, 0.12));
    buf.set(x, y + 1, shade(petals, -0.12));
    buf.set(x + 1, y + 1, '#f7d154');
  }
}

/** Fern: arched fronds in thin blades. */
function drawFern(buf: PixelBuf): void {
  pot(buf, { x: 4, y: 9, w: 8, h: 7 }, MATERIALS.terracotta);
  buf.rect(5, 9, 6, 1, SOIL);
  const green = MATERIALS.leaf;
  const fronds: [number, number, number][] = [
    [0, 7, 0],
    [16, 7, 0],
    [2, 1, 1],
    [14, 1, 0],
    [5, -3, 1],
    [11, -3, 1],
    [8, -5, 1],
    [-1, 11, 0],
    [17, 11, 0],
  ];
  fronds.forEach(([toX, toY, light]) =>
    leafBlade(buf, { fromX: 8, fromY: 9, toX: toX, toY: toY, width: 2.6 }, light ? green : ramp(green.dk, 0.07), toX < 8),
  );
  buf.set(8, -5, green.hi);
}

const SMALL_PLANT_DRAWERS: Readonly<Record<SmallPlantKind, (buf: PixelBuf, seed: number) => void>> = {
  succulent: drawSucculent,
  flower: drawFlower,
  fern: drawFern,
};

/** Small pot plant (one tile): fern (default), succulent or flower. */
export function plantSmall(variant: string | undefined, seed: number): BufFurniture {
  const sheet = floorSheet(1, 1, 10);
  const kind: SmallPlantKind = variant === 'succulent' || variant === 'flower' ? variant : 'fern';
  SMALL_PLANT_DRAWERS[kind](sheet.buf, seed);
  sheet.buf.outline();
  contact(sheet.buf, { x: 3, y: 14, w: 10, h: 2 }, 0.24);
  return { base: sheet };
}

type TallPlantKind = 'ficus' | 'bonsai' | 'palm' | 'monstera';

/** Bonsai: low wooden stand, ceramic tray pot and a canopy in "clouds". */
function drawBonsai(buf: PixelBuf, seed: number): void {
  const stand = MATERIALS.walnut;
  topFace(buf, { x: 1, y: 7, w: 14, h: 3 }, stand);
  frontFace(buf, { x: 1, y: 10, w: 14, h: 3 }, stand);
  for (const x of [2, 12]) buf.rect(x, 13, 2, 3, stand.dd);
  const tray = ramp('#4f6a8f', 0.07);
  buf.rect(3, 4, 10, 1, tray.lt);
  buf.rect(3, 5, 10, 2, tray.base);
  buf.hline(4, 11, 4, SOIL);
  buf.vline(12, 5, 6, tray.dk);
  buf.hline(4, 11, 6, tray.dk);
  // Twisted trunk with exposed roots.
  const trunk = ramp('#7a5a40', 0.08);
  buf.line(7, 4, 6, 0, trunk.base, 2);
  buf.line(6, 0, 9, -4, trunk.base, 2);
  buf.line(9, -4, 8, -8, trunk.base, 1);
  buf.line(8, -3, 4, -5, trunk.base, 1);
  buf.line(9, -5, 12, -6, trunk.base, 1);
  buf.set(6, 3, trunk.dk);
  buf.set(9, 4, trunk.lt);
  buf.set(5, 4, trunk.lt);
  foliage(buf, { cx: 4, cy: -6.5, rx: 3.6, ry: 2.2 }, MATERIALS.leafDark, seed + 3);
  foliage(buf, { cx: 12.5, cy: -7.5, rx: 3.2, ry: 2 }, MATERIALS.leafDark, seed + 4);
  foliage(buf, { cx: 8.5, cy: -10.5, rx: 4, ry: 2.4 }, MATERIALS.leaf, seed + 5);
}

/** Palm: pinnate fronds opening in a fan (back ones dark, front ones light). */
function drawPalm(buf: PixelBuf): void {
  pot(buf, { x: 3, y: 6, w: 10, h: 10 }, MATERIALS.ceramic);
  buf.rect(4, 6, 8, 1, SOIL);
  const green = MATERIALS.leaf;
  const dark = ramp(MATERIALS.leaf.dk, 0.07);
  for (const stemX of [6, 8, 10]) buf.line(8, 6, stemX, -4, '#86a04f', 1);
  const fronds: [number, number, number, number, Ramp][] = [
    [7, -3, -2, -20, dark],
    [9, -3, 17, -19, dark],
    [7, -2, -5, -8, green],
    [9, -2, 21, -8, green],
    [8, -3, 8, -23, green],
  ];
  for (const [fromX, fromY, toX, toY, mat] of fronds)
    bigLeaf(buf, { fromX: fromX, fromY: fromY, toX: toX, toY: toY, width: 6 }, mat, 'pinnate');
}

/** Monstera: big notched leaves, from the back ones to the front ones, with stems. */
function drawMonstera(buf: PixelBuf): void {
  pot(buf, { x: 3, y: 6, w: 10, h: 10 }, MATERIALS.terracotta);
  buf.rect(4, 6, 8, 1, SOIL);
  const green = ramp('#43995a', 0.08);
  const dark = ramp('#2f7a45', 0.08);
  const leaves: [number, number, number, number, number, Ramp][] = [
    [7, -7, 1, -17, 9, dark],
    [9, -7, 16, -16, 9, dark],
    [8, -6, 9, -21, 9, green],
    [6, 1, -3, -6, 9, green],
    [10, 1, 19, -5, 9, green],
    [8, 3, 6, -5, 7, dark],
  ];
  for (const [fromX, fromY] of leaves) buf.line(8, 6, fromX, fromY, '#2f6b3d');
  for (const [fromX, fromY, toX, toY, width, mat] of leaves)
    bigLeaf(buf, { fromX: fromX, fromY: fromY, toX: toX, toY: toY, width }, mat, 'monstera');
}

/** Ficus: full canopy in layers over a thin trunk. */
function drawFicus(buf: PixelBuf, seed: number): void {
  pot(buf, { x: 3, y: 6, w: 10, h: 10 }, MATERIALS.ceramic);
  buf.rect(4, 6, 8, 1, SOIL);
  const trunk = '#7a5a3c';
  buf.line(8, 6, 8, -4, trunk, 1);
  buf.line(7, 6, 7, 0, '#8e6b48', 1);
  buf.line(8, -1, 5, -5, trunk, 1);
  buf.line(8, -3, 11, -6, trunk, 1);
  foliage(buf, { cx: 8, cy: -10, rx: 7, ry: 5.5 }, MATERIALS.leafDark, seed + 7);
  foliage(buf, { cx: 6, cy: -13, rx: 4.6, ry: 3.6 }, MATERIALS.leaf, seed + 8);
  foliage(buf, { cx: 11.5, cy: -9, rx: 3.8, ry: 3.2 }, MATERIALS.leaf, seed + 9);
  foliage(buf, { cx: 4, cy: -7, rx: 3.2, ry: 2.6 }, MATERIALS.leaf, seed + 10);
}

const TALL_PLANT_DRAWERS: Readonly<Record<TallPlantKind, (buf: PixelBuf, seed: number) => void>> = {
  bonsai: drawBonsai,
  palm: drawPalm,
  monstera: drawMonstera,
  ficus: drawFicus,
};

/** Tall pot plant (one tile): ficus (default), palm, monstera or bonsai. */
export function plantTall(variant: string | undefined, seed: number): BufFurniture {
  const sheet = floorSheet(1, 1, 24, 6);
  const kind: TallPlantKind = variant === 'bonsai' || variant === 'palm' || variant === 'monstera' ? variant : 'ficus';
  TALL_PLANT_DRAWERS[kind](sheet.buf, seed);
  sheet.buf.outline();
  contact(sheet.buf, { x: 2, y: 14, w: 12, h: 3 }, 0.24);
  return { base: sheet };
}
