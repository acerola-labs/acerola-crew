// Office storage: bookshelf, binder shelf, filing cabinet, printer and trash bin.
// Drawing coordinates = footprint (0,0 at the top left; base at y = h*TILE).
import { ramp, type Ramp, shade } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, floorSheet } from '../../core/sprite.util';
import { ACCENTS, MATERIALS } from '../materials.data';
import { pick, type Rng, rngOf } from '../random.util';
import { contact, frontFace, topFace } from '../faces.util';
import { book, smallSucculent } from '../desk-items.util';
import { foliage, pot } from '../foliage.util';

/** Where an item is placed on a bookshelf: the buffer, the random source and the shelf geometry. */
interface ShelfSlot {
  buf: PixelBuf;
  rnd: Rng;
  seed: number;
  shelfIndex: number;
  /** Row of the first pixel above the shelf plank. */
  bottom: number;
}

/** Draws one bookshelf item at column x and returns the column where the next one starts. */
type ShelfItemDrawer = (slot: ShelfSlot, x: number) => number;

/** A small potted plant. */
function shelfPlant(slot: ShelfSlot, x: number): number {
  const { buf, seed, shelfIndex, bottom } = slot;
  pot(buf, { x, y: bottom - 3, w: 4, h: 4 }, MATERIALS.ceramic);
  foliage(buf, { cx: x + 2, cy: bottom - 5, rx: 2.5, ry: 2 }, MATERIALS.leaf, seed + x + shelfIndex * 7);
  return x + 5;
}

/** An archive box. */
function shelfArchiveBox(slot: ShelfSlot, x: number): number {
  const { buf, rnd, bottom } = slot;
  const boxColor = pick(rnd, ['#e9e4d6', '#c9a46e', '#9fb6cf']);
  buf.rect(x, bottom - 4, 5, 5, boxColor);
  buf.hline(x, x + 4, bottom - 4, shade(boxColor, 0.1));
  buf.rect(x + 1, bottom - 2, 3, 1, shade(boxColor, -0.2));
  return x + 6;
}

/** A trophy on a wooden base. */
function shelfTrophy(slot: ShelfSlot, x: number): number {
  const { buf, bottom } = slot;
  buf.rect(x + 1, bottom - 4, 3, 2, '#f2c14e');
  buf.set(x, bottom - 4, '#d9a42e');
  buf.set(x + 4, bottom - 4, '#d9a42e');
  buf.set(x + 2, bottom - 2, '#d9a42e');
  buf.rect(x + 1, bottom - 1, 3, 2, '#6b4a32');
  return x + 6;
}

/** A group of books of varying heights (sometimes leaning). */
function shelfBooks(slot: ShelfSlot, start: number): number {
  const { buf, rnd, bottom } = slot;
  let x = start;
  const count = 2 + Math.floor(rnd() * 4);
  for (let i = 0; i < count && x < 29; i++) {
    const bookWidth = 1 + Math.floor(rnd() * 2);
    const bookHeight = 6 + Math.floor(rnd() * 4);
    book(buf, { x, y: bottom - bookHeight + 1, w: bookWidth, h: bookHeight }, pick(rnd, ACCENTS));
    x += bookWidth;
  }
  if (rnd() < 0.3 && x < 26) {
    buf.line(x, bottom, x + 3, bottom - 6, pick(rnd, ACCENTS), 1);
    buf.line(x + 1, bottom, x + 4, bottom - 6, pick(rnd, ACCENTS), 1);
    return x + 5;
  }
  return x + 1;
}

/** Item kinds picked by one random roll: the first whose chance and column limit match wins (books otherwise). */
const SHELF_ITEMS: readonly { chance: number; maxX: number; draw: ShelfItemDrawer }[] = [
  { chance: 0.12, maxX: 25, draw: shelfPlant },
  { chance: 0.2, maxX: 24, draw: shelfArchiveBox },
  { chance: 0.26, maxX: 26, draw: shelfTrophy },
];

/** Fills one shelf from left to right with random items. */
function fillShelf(slot: ShelfSlot): void {
  let x = 3;
  while (x < 29) {
    const roll = slot.rnd();
    const item = SHELF_ITEMS.find((candidate) => roll < candidate.chance && x < candidate.maxX);
    x = (item?.draw ?? shelfBooks)(slot, x);
  }
}

/** Shelf plank rows of the bookshelf. */
const BOOKSHELF_PLANKS = [-8, 3, 15];

/** Bookshelf body: top, sides, back panel and planks. */
function drawBookshelfBody(buf: PixelBuf, wood: Ramp): void {
  topFace(buf, { x: 0, y: -21, w: 32, h: 3 }, wood);
  buf.rect(0, -18, 32, 34, wood.dk);
  buf.rect(2, -17, 28, 31, shade(wood.dd, -0.12));
  buf.vline(0, -18, 15, wood.lt);
  buf.vline(1, -18, 15, wood.base);
  buf.vline(30, -18, 15, wood.base);
  buf.vline(31, -18, 15, wood.dd);
  for (const plank of BOOKSHELF_PLANKS) {
    buf.hline(1, 30, plank, wood.lt);
    buf.hline(1, 30, plank + 1, wood.dk);
  }
  buf.hline(0, 31, 15, wood.dd);
}

/** Two-tile bookshelf with three shelves of random books, plants, boxes and trophies. */
export function bookshelf(seed: number): BufFurniture {
  const sheet = floorSheet(2, 1, 22);
  const buf = sheet.buf;
  const rnd = rngOf(seed, 21);
  drawBookshelfBody(buf, MATERIALS.oak);
  // Contents of each shelf (resting on the plank below).
  BOOKSHELF_PLANKS.forEach((plank, shelfIndex) => fillShelf({ buf, rnd, seed, shelfIndex, bottom: plank - 1 }));
  buf.outline();
  contact(buf, { x: -1, y: 13, w: 34, h: 4 }, 0.22);
  return { base: sheet };
}

const BINDER_COLORS = ['#3f7fd8', '#ec8a3c', '#4cae6a', '#3f7fd8', '#ec8a3c', '#e05a5a', '#f2c14e'];
const BINDER_PLANKS = [-8, 3, 15];
const BINDER_TOPS = [-17, -6, 5];

/** Cardboard boxes on the bottom shelf. */
function drawCardboardBoxes(buf: PixelBuf, bottom: number): void {
  buf.rect(2, bottom - 6, 6, 7, MATERIALS.cardboard.base);
  buf.hline(2, 7, bottom - 6, MATERIALS.cardboard.lt);
  buf.rect(3, bottom - 4, 4, 2, '#f4efe2');
  buf.rect(8, bottom - 5, 6, 6, MATERIALS.cardboard.dk);
  buf.hline(8, 13, bottom - 5, MATERIALS.cardboard.base);
  buf.rect(9, bottom - 3, 4, 2, '#f4efe2');
}

/** A row of binders standing on a shelf. */
function drawBinderRow(buf: PixelBuf, rnd: Rng, shelf: { bottom: number; height: number }): void {
  const { bottom, height } = shelf;
  let x = 2;
  while (x < 14) {
    const color = pick(rnd, BINDER_COLORS);
    const binderHeight = Math.min(height - 1, 8 + Math.floor(rnd() * 2));
    buf.rect(x, bottom - binderHeight + 1, 2, binderHeight, color);
    buf.vline(x, bottom - binderHeight + 1, bottom, shade(color, 0.1));
    buf.set(x, bottom - binderHeight + 3, '#f4f2ee');
    buf.set(x + 1, bottom - binderHeight + 3, '#f4f2ee');
    buf.set(x + 1, bottom - 1, shade(color, -0.2));
    x += 2;
    if (rnd() < 0.12) x += 1;
  }
}

/** One-tile white shelf of binders (sometimes cardboard boxes on the bottom shelf). */
export function binderShelf(seed: number): BufFurniture {
  const sheet = floorSheet(1, 1, 22);
  const buf = sheet.buf;
  const white = ramp('#ecebe6', 0.05);
  const rnd = rngOf(seed, 23);
  topFace(buf, { x: 0, y: -21, w: 16, h: 3 }, white);
  buf.rect(0, -18, 16, 34, white.dk);
  buf.rect(1, -17, 14, 31, '#7d8592');
  buf.vline(0, -18, 15, white.lt);
  buf.vline(15, -18, 15, white.dd);
  for (const plank of BINDER_PLANKS) {
    buf.hline(1, 14, plank, white.lt);
    buf.hline(1, 14, plank + 1, white.dk);
  }
  BINDER_TOPS.forEach((top, i) => {
    const bottom = BINDER_PLANKS[i] - 1;
    if (i === 2 && rnd() < 0.6) drawCardboardBoxes(buf, bottom);
    else drawBinderRow(buf, rnd, { bottom, height: bottom - top + 1 });
  });
  buf.outline();
  contact(buf, { x: 0, y: 13, w: 16, h: 4 }, 0.22);
  return { base: sheet };
}

/** Metal filing cabinet with three drawers and a small plant on top. */
export function filingCabinet(): BufFurniture {
  const sheet = floorSheet(1, 1, 8);
  const buf = sheet.buf;
  const mat = ramp('#c3c9d2', 0.06);
  topFace(buf, { x: 1, y: -7, w: 14, h: 4 }, mat);
  frontFace(buf, { x: 1, y: -3, w: 14, h: 19 }, mat);
  for (const y of [3, 9]) {
    buf.hline(1, 14, y, mat.dd);
    buf.hline(1, 14, y + 1, mat.lt);
  }
  for (const y of [-1, 5, 11]) {
    buf.rect(6, y, 4, 1, '#7d8592');
    buf.rect(6, y + 1, 4, 1, '#eef1f5');
    buf.set(5, y + 1, '#9aa2ae');
  }
  buf.set(2, -3, mat.hi);
  // Small plant on top.
  smallSucculent(buf, 9, -9);
  buf.outline();
  contact(buf, { x: 0, y: 13, w: 16, h: 4 }, 0.22);
  return { base: sheet };
}

/** Office printer on a paper-tray cabinet. */
export function printer(): BufFurniture {
  const sheet = floorSheet(1, 1, 14);
  const buf = sheet.buf;
  const body = ramp('#dfe2e7', 0.05);
  const dark = ramp('#7b8391', 0.06);
  // Cabinet with paper trays.
  frontFace(buf, { x: 0, y: 2, w: 16, h: 14 }, body);
  for (const y of [6, 10]) {
    buf.hline(1, 14, y, body.dd);
    buf.rect(6, y + 1, 4, 1, dark.base);
  }
  // Printer body.
  topFace(buf, { x: 0, y: -11, w: 16, h: 6 }, body);
  buf.rect(1, -10, 14, 3, '#f4f5f7');
  buf.hline(1, 14, -8, '#c9ced6');
  frontFace(buf, { x: 0, y: -5, w: 16, h: 7 }, body);
  // Control panel with screen and LED.
  buf.rect(10, -10, 5, 3, dark.base);
  buf.rect(11, -9, 3, 1, '#7fd0ff');
  buf.set(14, -8, '#5fd07a');
  // Paper output.
  buf.rect(2, -4, 9, 2, '#3d4350');
  buf.rect(3, -5, 7, 2, '#fbfbf8');
  buf.hline(3, 9, -3, '#e3e1da');
  buf.set(13, -2, '#5fd07a');
  buf.outline();
  contact(buf, { x: -1, y: 13, w: 18, h: 4 }, 0.22);
  return { base: sheet };
}

/** Tapered trash bin with crumpled paper. */
export function trashBin(): BufFurniture {
  const sheet = floorSheet(1, 1, 2);
  const buf = sheet.buf;
  const mat = ramp('#8a96a8', 0.07);
  // Tapered body.
  for (let y = 7; y <= 15; y++) {
    const inset = y > 13 ? 1 : 0;
    buf.hline(4 + inset, 11 - inset, y, mat.base);
    buf.set(4 + inset, y, mat.lt);
    buf.set(11 - inset, y, mat.dk);
  }
  buf.hline(5, 10, 15, mat.dk);
  // Mouth (ellipse) with crumpled paper.
  buf.ellipse(8, 6.5, 4.5, 2, mat.lt);
  buf.ellipse(8, 6.6, 3.5, 1.3, '#3b4150');
  buf.rect(6, 5, 3, 2, '#f4f2ee');
  buf.set(8, 5, '#d8d4ca');
  buf.set(9, 6, '#f7d154');
  buf.outline();
  contact(buf, { x: 3, y: 14, w: 10, h: 2 }, 0.22);
  return { base: sheet };
}
