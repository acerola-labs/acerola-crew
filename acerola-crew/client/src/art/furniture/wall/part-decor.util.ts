// Wall decor: whiteboard, clock, painting, sign, mirror and wall shelf.
// Drawing coordinates: x = 0 at the left edge of the wall section, y = 0 at the baseboard line; the wall face
// goes from y = -32 (top, with the cap down to -28) to 0.
import { ramp, shade } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, rectAt, wallSheet } from '../../core/sprite.util';
import { ACCENTS, MATERIALS } from '../materials.data';
import { pick, type Rng, rngOf } from '../random.util';
import { glass } from '../faces.util';
import { book, mug, smallSucculent } from '../desk-items.util';
import { foliage, pot } from '../foliage.util';
import { wallShadow } from './shadow.util';

/** Three-tile wall whiteboard with a marker tray (the board region is dynamic). */
export function whiteboard(): BufFurniture {
  const sheet = wallSheet(3);
  const buf = sheet.buf;
  const frame = ramp('#c3cad4', 0.06);
  const x = 2;
  const y = -27;
  const w = 44;
  const h = 19;
  buf.rect(x, y, w, h, frame.base);
  buf.hline(x, x + w - 1, y, frame.hi);
  buf.vline(x, y, y + h - 1, frame.lt);
  buf.vline(x + w - 1, y, y + h - 1, frame.dk);
  buf.hline(x, x + w - 1, y + h - 1, frame.dk);
  buf.rect(x + 1, y + 1, w - 2, h - 2, '#fbfcfd');
  // Subtle reflection.
  buf.line(x + 30, y + 1, x + 24, y + h - 2, 'rgba(210,225,240,0.5)');
  buf.line(x + 33, y + 1, x + 27, y + h - 2, 'rgba(210,225,240,0.35)');
  // Tray with markers and eraser.
  buf.rect(x + 3, y + h, w - 6, 2, frame.base);
  buf.hline(x + 3, x + w - 4, y + h, frame.lt);
  for (const [i, markerColor] of [
    [0, '#e05a5a'],
    [3, '#3f7fd8'],
    [6, '#2b2f3b'],
    [9, '#4cae6a'],
  ] as const) {
    buf.rect(x + 8 + i, y + h - 1, 2, 1, markerColor);
  }
  buf.rect(x + w - 14, y + h - 2, 5, 2, '#3a3f4b');
  buf.hline(x + w - 14, x + w - 10, y + h - 2, '#f2efe6');
  buf.outline();
  wallShadow(buf, { x: x - 1, y: y - 1, w: w + 2, h: h + 3 });
  sheet.rects = { board: rectAt(sheet, x + 2, y + 2, w - 4, h - 4) };
  return { base: sheet };
}

/** Round wall clock (the face region is dynamic). */
export function clock(): BufFurniture {
  const sheet = wallSheet(1);
  const buf = sheet.buf;
  const cx = 8;
  const cy = -21.5;
  buf.ellipse(cx, cy, 6.5, 6.5, '#3a3f4b');
  buf.ellipse(cx, cy, 5.5, 5.5, '#fbfbf8');
  buf.ellipse(cx - 1, cy - 1, 3, 3, '#ffffff');
  // Hour marks.
  for (const [dx, dy] of [
    [0, -5],
    [5, 0],
    [0, 4],
    [-5, 0],
  ] as const)
    buf.set(Math.floor(cx + dx), Math.floor(cy + dy), '#5a6070');
  buf.outline();
  wallShadow(buf, { x: 1, y: -29, w: 14, h: 14 });
  sheet.rects = { face: rectAt(sheet, 3, -27, 10, 10) };
  return { base: sheet };
}

/** Framed landscape painting whose palette depends on the seed (the art region is dynamic). */
export function painting(seed: number): BufFurniture {
  const sheet = wallSheet(2);
  const buf = sheet.buf;
  const frame = ramp('#c89b5c', 0.07);
  const x = 3;
  const y = -27;
  const w = 26;
  const h = 17;
  buf.rect(x, y, w, h, frame.base);
  buf.hline(x, x + w - 1, y, frame.hi);
  buf.vline(x, y, y + h - 1, frame.lt);
  buf.vline(x + w - 1, y, y + h - 1, frame.dk);
  buf.hline(x, x + w - 1, y + h - 1, frame.dk);
  const artX = x + 2;
  const artY = y + 2;
  const artW = w - 4;
  const artH = h - 4;
  // Default landscape: sky, sun, mountains and lake.
  const rnd = rngOf(seed, 41);
  const warm = rnd() < 0.5;
  for (let i = 0; i < artH; i++) buf.hline(artX, artX + artW - 1, artY + i, shade(warm ? '#f6c48a' : '#9fd3f0', -i * 0.012));
  buf.ellipse(artX + 15, artY + 3, 2, 2, warm ? '#fff2c2' : '#fffbe6');
  const mountain = warm ? '#7a5a8a' : '#5a7fa8';
  for (let i = 0; i < artW; i++) {
    const ridge = Math.round(3 + 2.5 * Math.sin(i * 0.55 + seed) + 1.5 * Math.sin(i * 1.3));
    buf.vline(artX + i, artY + artH - 4 - ridge, artY + artH - 4, mountain);
    buf.set(artX + i, artY + artH - 4 - ridge, shade(mountain, 0.15));
  }
  buf.rect(artX, artY + artH - 4, artW, 4, warm ? '#4f8a6a' : '#3f7fb0');
  buf.hline(artX + 3, artX + 9, artY + artH - 3, 'rgba(255,255,255,0.5)');
  buf.outline();
  wallShadow(buf, { x: x - 1, y: y - 1, w: w + 2, h: h + 2 });
  sheet.rects = { art: rectAt(sheet, artX, artY, artW, artH) };
  return { base: sheet };
}

/** Wall sign plate (the sign region is dynamic). */
export function sign(): BufFurniture {
  const sheet = wallSheet(3);
  const buf = sheet.buf;
  const x = 3;
  const y = -28;
  const w = 42;
  const h = 11;
  const frame = ramp('#3a4256', 0.07);
  buf.rect(x, y, w, h, frame.base);
  buf.hline(x, x + w - 1, y, frame.lt);
  buf.hline(x, x + w - 1, y + h - 1, frame.dd);
  buf.rect(x + 1, y + 1, w - 2, h - 2, '#f7f3e8');
  buf.hline(x + 1, x + w - 2, y + 1, '#ffffff');
  buf.hline(x + 1, x + w - 2, y + h - 2, '#e6e0cf');
  // Screws.
  buf.set(x + 2, y + 2, '#b9c0ca');
  buf.set(x + w - 3, y + 2, '#b9c0ca');
  buf.set(x + 2, y + h - 3, '#b9c0ca');
  buf.set(x + w - 3, y + h - 3, '#b9c0ca');
  buf.outline();
  wallShadow(buf, { x: x - 1, y: y - 1, w: w + 2, h: h + 2 });
  sheet.rects = { sign: rectAt(sheet, x + 4, y + 2, w - 8, h - 4) };
  return { base: sheet };
}

/** Wall mirror above the sink (the glass region is dynamic). */
export function mirror(): BufFurniture {
  const sheet = wallSheet(1);
  const buf = sheet.buf;
  const x = 2;
  const y = -28;
  const w = 12;
  const h = 14;
  const frame = ramp('#c3cad4', 0.06);
  buf.rect(x, y, w, h, frame.base);
  buf.hline(x, x + w - 1, y, frame.hi);
  buf.vline(x + w - 1, y, y + h - 1, frame.dk);
  buf.rect(x + 1, y + 1, w - 2, h - 2, '#cfe6f2');
  glass(buf, { x: x + 1, y: y + 1, w: w - 2, h: h - 2 }, { alpha: 0.5 });
  buf.line(x + 8, y + 1, x + 3, y + h - 2, 'rgba(255,255,255,0.75)');
  buf.outline();
  wallShadow(buf, { x: x - 1, y: y - 1, w: w + 2, h: h + 2 });
  // Glass (without the frame): the world may draw there the reflection of whoever stands at the sink.
  sheet.rects = { glass: rectAt(sheet, x + 1, y + 1, w - 2, h - 2) };
  return { base: sheet };
}

const SHELF_WOOD = MATERIALS.oak;

/** One wooden plank with its two brackets. */
function drawPlank(buf: PixelBuf, y: number): void {
  buf.rect(1, y, 30, 2, SHELF_WOOD.lt);
  buf.hline(1, 30, y, SHELF_WOOD.hi);
  buf.hline(1, 30, y + 1, SHELF_WOOD.dk);
  for (const x of [4, 26]) buf.rect(x, y + 2, 2, 2, '#5a6070');
}

/** Top shelf: a row of books, a leaning pair and a potted plant. */
function drawTopShelf(buf: PixelBuf, rnd: Rng, seed: number): void {
  let x = 3;
  const count = 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < count; i++) {
    const bookWidth = 1 + Math.floor(rnd() * 2);
    const bookHeight = 5 + Math.floor(rnd() * 3);
    book(buf, { x, y: -19 - bookHeight, w: bookWidth, h: bookHeight }, pick(rnd, ACCENTS));
    x += bookWidth;
  }
  buf.line(x, -20, x + 3, -25, pick(rnd, ACCENTS));
  buf.line(x + 1, -20, x + 4, -25, pick(rnd, ACCENTS));
  pot(buf, { x: 21, y: -23, w: 5, h: 4 }, MATERIALS.ceramic);
  foliage(buf, { cx: 23.5, cy: -25, rx: 3, ry: 2.2 }, MATERIALS.leaf, seed + 2);
  buf.line(22, -23, 20, -20, MATERIALS.leaf.dk);
  buf.line(25, -23, 27, -19, MATERIALS.leaf.base);
}

/** Bottom shelf with boxes, a trophy, a mug and a succulent. */
function drawDecorShelf(buf: PixelBuf): void {
  buf.rect(3, -14, 6, 5, '#e9e4d6');
  buf.hline(3, 8, -14, '#f7f3e8');
  buf.rect(4, -12, 4, 1, '#c9bfa6');
  buf.rect(11, -13, 3, 2, '#f2c14e');
  buf.set(10, -13, '#d9a42e');
  buf.set(14, -13, '#d9a42e');
  buf.set(12, -11, '#d9a42e');
  buf.rect(11, -10, 3, 1, '#6b4a32');
  mug(buf, 18, -13, '#3f7fd8');
  smallSucculent(buf, 24, -12);
}

/** Bottom shelf with four books, a cardboard box and a framed picture. */
function drawBooksShelf(buf: PixelBuf, rnd: Rng): void {
  for (let i = 0; i < 4; i++) book(buf, { x: 4 + i * 2, y: -16, w: 2, h: 7 }, pick(rnd, ACCENTS));
  buf.rect(14, -13, 7, 4, '#c99a5e');
  buf.hline(14, 20, -13, '#dcb27a');
  buf.rect(23, -15, 4, 6, '#3a3f4b');
  buf.rect(24, -14, 2, 2, '#8fc8f0');
}

/** Bottom shelf with a succulent, a gift box and a few books. */
function drawGiftShelf(buf: PixelBuf, rnd: Rng): void {
  smallSucculent(buf, 4, -12);
  buf.rect(10, -15, 5, 6, '#f4f2ee');
  buf.rect(11, -14, 3, 3, '#e47aa8');
  for (let i = 0; i < 3; i++) book(buf, { x: 18 + i * 2, y: -15 + (i % 2), w: 2, h: 6 - (i % 2) }, pick(rnd, ACCENTS));
}

/** Bottom shelf contents, picked by the seed. */
const BOTTOM_SHELVES: readonly ((buf: PixelBuf, rnd: Rng) => void)[] = [drawDecorShelf, drawBooksShelf, drawGiftShelf];

/** Wall shelf (two tiles): books and a plant on the top plank, a variant by seed on the bottom one. */
export function shelfWall(seed: number): BufFurniture {
  const sheet = wallSheet(2);
  const buf = sheet.buf;
  const rnd = rngOf(seed, 51);
  drawPlank(buf, -19);
  drawPlank(buf, -9);
  drawTopShelf(buf, rnd, seed);
  (BOTTOM_SHELVES[seed % BOTTOM_SHELVES.length] ?? drawGiftShelf)(buf, rnd);
  buf.outline();
  return { base: sheet };
}
