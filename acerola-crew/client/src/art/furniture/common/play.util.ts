// Lounge games and extras: coffee table, ping-pong table, beanbag and arcade machine.
// Drawing coordinates = footprint (base at y = h*TILE).
import { ramp, shade, type Ramp } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, floorSheet, rectAt } from '../../core/sprite.util';
import { contact, frontFace, topFace, woodGrain } from '../faces.util';
import { mug } from '../desk-items.util';

/** Low wooden coffee table with a fruit bowl and magazines. */
export function coffeeTable(seed: number): BufFurniture {
  const sheet = floorSheet(2, 1, 6);
  const buf = sheet.buf;
  const w = ramp('#5d4637', 0.06);
  for (const x of [2, 28]) {
    buf.rect(x, 9, 2, 5, w.dd);
  }
  topFace(buf, { x: 1, y: 1, w: 30, h: 8 }, w);
  woodGrain(buf, { x: 2, y: 2, w: 28, h: 6 }, { mat: w, seed: seed });
  buf.hline(1, 30, 9, w.base);
  buf.hline(1, 30, 10, w.dk);
  // Fruit bowl.
  buf.ellipse(11, 4, 4, 2, '#f4f2ee');
  buf.ellipse(11, 4.6, 3, 1.3, '#d6d2c8');
  for (const [x, y, fruitColor] of [
    [9, 2, '#ee8d3e'],
    [11, 2, '#e05a5a'],
    [13, 3, '#ee8d3e'],
    [10, 3, '#7cc45a'],
  ] as const) {
    buf.rect(x, y, 2, 2, fruitColor);
    buf.set(x, y, shade(fruitColor, 0.2));
  }
  // Magazines.
  buf.rect(19, 3, 8, 5, '#3f7fd8');
  buf.rect(20, 2, 7, 5, '#f4f2ee');
  buf.rect(21, 3, 4, 2, '#e05a5a');
  buf.hline(21, 25, 6, '#b9c2d0');
  if (seed % 2) mug(buf, 4, 4, '#f2c14e');
  buf.outline();
  contact(buf, { x: 0, y: 12, w: 32, h: 4 }, 0.22);
  return { base: sheet };
}

/** Three by two tile ping-pong table with a net. */
export function pingpongTable(): BufFurniture {
  const sheet = floorSheet(3, 2, 8);
  const buf = sheet.buf;
  const tabletop = ramp('#2f72b8', 0.07);
  // Legs.
  for (const x of [4, 42]) {
    buf.rect(x, 22, 2, 9, '#3a3f4b');
    buf.vline(x, 22, 30, '#5a6070');
  }
  buf.rect(22, 22, 4, 7, '#3a3f4b');
  // Top.
  buf.rect(0, -4, 48, 25, tabletop.lt);
  buf.hline(0, 47, 20, tabletop.dk);
  buf.hline(0, 47, 21, tabletop.dd);
  buf.rect(0, 22, 48, 1, '#2a2e38');
  // White lines: border and centre line (along the length).
  buf.hline(0, 47, -4, '#f4f6f8');
  buf.hline(0, 47, 19, '#f4f6f8');
  buf.vline(0, -4, 19, '#f4f6f8');
  buf.vline(47, -4, 19, '#f4f6f8');
  buf.hline(1, 46, 7, 'rgba(244,246,248,0.8)');
  // Net (runs north-south in the middle), with height.
  for (let y = -8; y <= 18; y++) {
    buf.set(23, y, y % 2 ? 'rgba(240,244,248,0.55)' : 'rgba(40,46,60,0.45)');
    buf.set(24, y, 'rgba(40,46,60,0.35)');
  }
  buf.hline(22, 25, -9, '#3a3f4b');
  buf.hline(22, 25, 19, '#3a3f4b');
  buf.vline(22, -9, 15, '#f4f6f8');
  buf.outline();
  contact(buf, { x: 0, y: 27, w: 48, h: 5 }, 0.22);
  return { base: sheet };
}

const BEANBAG: Readonly<Record<string, string>> = { red: '#d65454', blue: '#4f78c8', yellow: '#e8b83f', green: '#4fae6a' };

/** Beanbag chair in one of four colours (red by default). */
export function beanbag(variant: string | undefined): BufFurniture {
  const mat = ramp(BEANBAG[variant ?? 'red'] ?? BEANBAG.red, 0.08);
  const sheet = floorSheet(1, 1, 6);
  const buf = sheet.buf;
  buf.ellipse(8, 9, 7.5, 6, mat.dk);
  buf.ellipse(7.6, 8, 7, 5.5, mat.base);
  buf.ellipse(7.2, 6.5, 5, 3.5, mat.lt);
  buf.ellipse(8, 7.5, 3.5, 2, mat.base);
  buf.set(4, 4, mat.hi);
  buf.set(5, 3, mat.hi);
  buf.set(6, 3, mat.hi);
  buf.hline(4, 12, 14, mat.dd);
  buf.outline();
  contact(buf, { x: 0, y: 12, w: 16, h: 4 }, 0.24);
  return { base: sheet };
}

const ARCADE_SCREEN = { x: 3, y: -16, w: 10, h: 7 };

/** Lit marquee above the screen with its row of red lamps. */
function drawArcadeMarquee(buf: PixelBuf): void {
  buf.rect(1, -22, 14, 4, '#f2c14e');
  buf.hline(1, 14, -22, '#fff2b0');
  for (const x of [3, 5, 8, 10, 12]) buf.set(x, -20, '#e05a5a');
}

/** Dark bezel with the game screen (a few sprites of the default game). */
function drawArcadeScreen(buf: PixelBuf): void {
  const { x, y, w, h } = ARCADE_SCREEN;
  buf.rect(2, -17, 12, 9, '#1a1f2e');
  buf.rect(x, y, w, h, '#14213d');
  buf.rect(5, -13, 2, 2, '#7be08a');
  buf.rect(9, -15, 2, 1, '#ff79c6');
  buf.set(8, -11, '#f2c14e');
}

/** Slanted control panel with a joystick and three buttons. */
function drawArcadeControls(buf: PixelBuf, mat: Ramp): void {
  buf.rect(1, -7, 14, 4, mat.hi);
  buf.hline(1, 14, -4, mat.dk);
  buf.rect(4, -7, 2, 2, '#e05a5a');
  buf.set(4, -7, '#ff9a9a');
  buf.vline(5, -5, -4, '#2a2e38');
  for (const [x, buttonColor] of [
    [9, '#3f7fd8'],
    [11, '#f2c14e'],
    [13, '#4cae6a'],
  ] as const)
    buf.set(x, -6, buttonColor);
}

/** Arcade cabinet with a lit marquee, a screen and controls. */
export function arcade(): BufFurniture {
  const sheet = floorSheet(1, 1, 24);
  const buf = sheet.buf;
  const mat = ramp('#5b3f9a', 0.07);
  frontFace(buf, { x: 1, y: -20, w: 14, h: 36 }, mat);
  buf.vline(1, -20, 15, mat.lt);
  drawArcadeMarquee(buf);
  drawArcadeScreen(buf);
  drawArcadeControls(buf, mat);
  // Coin slot.
  buf.rect(5, 2, 6, 6, mat.dd);
  buf.set(6, 4, '#f2a03d');
  buf.set(9, 4, '#f2a03d');
  // Side art.
  buf.line(2, 13, 6, 9, '#e47aa8');
  buf.line(3, 13, 7, 9, '#36b0b0');
  buf.outline();
  contact(buf, { x: 0, y: 13, w: 16, h: 4 }, 0.26);
  const { x, y, w, h } = ARCADE_SCREEN;
  sheet.rects = { screen: rectAt(sheet, x, y, w, h) };
  return { base: sheet };
}
