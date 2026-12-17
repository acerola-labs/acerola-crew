// Pantry: counter, sink counter, coffee machine, microwave, fridge and vending machine.
// Drawing coordinates = footprint (base at y = h*TILE).
import { ramp, shade } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, floorSheet, rectAt } from '../../core/sprite.util';
import { pick, rngOf } from '../random.util';
import { contact, frontFace, glass, topFace } from '../faces.util';

const CABINET = ramp('#d8b98f', 0.06);
const COUNTER_TOP = ramp('#eceae5', 0.04);
const HANDLE = '#8b939f';

/** Cabinet fronts of a counter. */
type CounterKind = 'plain' | 'drawers' | 'doors';

/** Removes the side outline (x = -1 and x = 16) for modules that fit side by side. */
function seamless(buf: PixelBuf, w = 16): void {
  for (let y = -buf.oy; y < buf.h - buf.oy; y++) {
    buf.clear(-1, y);
    buf.clear(w, y);
  }
}
/** Counter front with three drawers. */
function drawDrawerFront(buf: PixelBuf): void {
  for (const y of [8, 11]) {
    buf.hline(1, 14, y, CABINET.dd);
    buf.hline(1, 14, y + 1, CABINET.lt);
  }
  for (const y of [6, 9, 12]) buf.rect(6, y, 4, 1, HANDLE);
}

/** Counter front with two doors. */
function drawDoorFront(buf: PixelBuf): void {
  buf.vline(7, 6, 13, CABINET.dd);
  buf.vline(8, 6, 13, CABINET.lt);
  buf.rect(5, 8, 1, 3, HANDLE);
  buf.rect(10, 8, 1, 3, HANDLE);
}

/** Plain counter front with a single handle. */
function drawPlainFront(buf: PixelBuf): void {
  buf.rect(12, 8, 1, 3, HANDLE);
  buf.hline(1, 14, 6, CABINET.lt);
}

const COUNTER_FRONTS: Readonly<Record<CounterKind, (buf: PixelBuf) => void>> = {
  drawers: drawDrawerFront,
  doors: drawDoorFront,
  plain: drawPlainFront,
};

/** Counter against the north wall: light top and wooden cabinet. */
function counterBase(buf: PixelBuf, kind: CounterKind): void {
  // Cabinet.
  frontFace(buf, { x: 0, y: 5, w: 16, h: 11 }, CABINET);
  buf.vline(0, 5, 15, CABINET.lt);
  buf.vline(15, 5, 13, CABINET.dd);
  buf.rect(1, 14, 14, 2, '#5a4a3c');
  buf.hline(1, 14, 14, '#43372d');
  COUNTER_FRONTS[kind](buf);
  // Light stone top with an edge.
  topFace(buf, { x: 0, y: -3, w: 16, h: 7 }, COUNTER_TOP);
  buf.hline(0, 15, 4, COUNTER_TOP.dk);
  buf.hline(0, 15, 3, COUNTER_TOP.hi);
  for (const [x, y] of [
    [3, -1],
    [11, 1],
    [7, 0],
  ] as const)
    buf.set(x, y, COUNTER_TOP.base);
}

/** Pantry counter module (one tile); the 'drawers' variant shows drawer fronts. */
export function counter(variant: string | undefined): BufFurniture {
  const sheet = floorSheet(1, 1, 6);
  counterBase(sheet.buf, variant === 'drawers' ? 'drawers' : 'plain');
  sheet.buf.outline();
  seamless(sheet.buf);
  contact(sheet.buf, { x: 0, y: 14, w: 16, h: 3 }, 0.2);
  return { base: sheet };
}

/** Counter with a built-in stainless steel basin and a gooseneck faucet. */
export function counterSink(): BufFurniture {
  const sheet = floorSheet(1, 1, 10);
  const buf = sheet.buf;
  counterBase(buf, 'doors');
  // Built-in stainless steel basin.
  buf.rect(3, -1, 10, 4, '#aeb6c2');
  buf.rect(4, 0, 8, 3, '#7d8592');
  buf.hline(4, 11, 0, '#5d6573');
  buf.set(8, 2, '#3d4350');
  buf.hline(3, 12, -1, '#d3d8df');
  // Faucet (gooseneck).
  buf.rect(7, -6, 2, 5, '#c3cad4');
  buf.hline(7, 10, -7, '#e3e7ec');
  buf.set(10, -6, '#c3cad4');
  buf.set(9, -7, '#ffffff');
  buf.rect(5, -3, 1, 2, '#c3cad4');
  buf.outline();
  seamless(buf);
  contact(buf, { x: 0, y: 14, w: 16, h: 3 }, 0.2);
  return { base: sheet };
}

/** Espresso machine body: panel and lights, group head, cup and tray. */
function drawEspressoMachine(buf: PixelBuf, isOn: boolean): void {
  const body = ramp('#3a3f4b', 0.06);
  const steel = ramp('#c3cad4', 0.06);
  topFace(buf, { x: 2, y: -15, w: 12, h: 3 }, steel);
  buf.rect(2, -12, 12, 13, body.base);
  buf.vline(2, -12, 0, body.lt);
  buf.vline(13, -12, 0, body.dd);
  // Panel and lights.
  buf.rect(3, -11, 10, 2, '#22262f');
  buf.set(4, -10, isOn ? '#5fd07a' : '#3b4a3f');
  buf.set(6, -10, isOn ? '#f2c14e' : '#4a4535');
  buf.rect(9, -11, 3, 2, isOn ? '#7fd0ff' : '#2a3a52');
  // Group head and spout.
  buf.rect(5, -7, 6, 2, steel.base);
  buf.hline(5, 10, -7, steel.hi);
  buf.rect(7, -5, 2, 1, steel.dk);
  // Cup and tray.
  buf.rect(4, 0, 8, 1, steel.dk);
  buf.hline(4, 11, -1, steel.base);
  buf.rect(6, -3, 4, 3, '#f4f2ee');
  buf.set(10, -2, '#d6d2c8');
  buf.hline(6, 9, -3, isOn ? '#6b4226' : '#f4f2ee');
  if (isOn) {
    buf.vline(7, -4, -3, '#7a4a2a');
    buf.set(8, -4, '#9a6a3e');
  }
}

/** Coffee machine on a counter; state >= 1 means it is on (lights, coffee in the cup and steam). */
export function coffeeMachine(state: number): BufFurniture {
  const sheet = floorSheet(1, 1, 18);
  const buf = sheet.buf;
  counterBase(buf, 'drawers');
  const isOn = state >= 1;
  drawEspressoMachine(buf, isOn);
  // Beans on top.
  buf.rect(10, -18, 3, 3, 'rgba(120,80,50,0.9)');
  buf.hline(10, 12, -18, 'rgba(240,240,240,0.8)');
  buf.outline();
  seamless(buf);
  contact(buf, { x: 0, y: 14, w: 16, h: 3 }, 0.2);
  if (isOn) {
    // Steam after the outline (it gets no border).
    for (const [x, y, alpha] of [
      [12, -17, 0.55],
      [13, -18, 0.45],
      [12, -19, 0.35],
    ] as const)
      buf.set(x, y, `rgba(255,255,255,${alpha})`);
  }
  return { base: sheet };
}

/** Microwave oven on a counter. */
export function microwave(): BufFurniture {
  const sheet = floorSheet(1, 1, 12);
  const buf = sheet.buf;
  counterBase(buf, 'plain');
  const body = ramp('#e8eaee', 0.05);
  topFace(buf, { x: 1, y: -11, w: 14, h: 3 }, body);
  frontFace(buf, { x: 1, y: -8, w: 14, h: 9 }, body);
  buf.rect(2, -7, 9, 6, '#2a303c');
  buf.hline(2, 10, -7, '#3d4656');
  buf.line(4, -7, 8, -2, 'rgba(255,255,255,0.12)');
  buf.rect(12, -7, 2, 2, '#1f2a1f');
  buf.set(12, -7, '#7be08a');
  buf.set(13, -7, '#7be08a');
  buf.set(12, -4, '#9aa2ae');
  buf.set(13, -4, '#9aa2ae');
  buf.set(12, -3, '#9aa2ae');
  buf.set(13, -3, '#9aa2ae');
  buf.outline();
  seamless(buf);
  contact(buf, { x: 0, y: 14, w: 16, h: 3 }, 0.2);
  return { base: sheet };
}

/** Tall fridge with a freezer, handles, magnets and a note. */
export function fridge(): BufFurniture {
  const sheet = floorSheet(1, 1, 24);
  const buf = sheet.buf;
  const shell = ramp('#dfe3e9', 0.05);
  topFace(buf, { x: 0, y: -23, w: 16, h: 3 }, shell);
  frontFace(buf, { x: 0, y: -20, w: 16, h: 34 }, shell);
  buf.vline(0, -20, 13, shell.hi);
  buf.rect(1, 14, 14, 2, '#4a505c');
  // Freezer / fridge divider.
  buf.hline(0, 15, -9, shell.dd);
  buf.hline(0, 15, -8, shell.lt);
  // Handles.
  buf.rect(12, -17, 2, 6, '#9aa2ae');
  buf.vline(12, -17, -12, '#c3cad4');
  buf.rect(12, -5, 2, 9, '#9aa2ae');
  buf.vline(12, -5, 3, '#c3cad4');
  // Magnets and note.
  buf.rect(3, -4, 4, 5, '#fbf4c0');
  buf.hline(4, 6, -2, '#c9b77a');
  buf.hline(4, 5, 0, '#c9b77a');
  buf.set(5, -5, '#e05a5a');
  buf.set(8, 4, '#3f7fd8');
  buf.set(4, 6, '#4cae6a');
  buf.set(3, -15, '#f2c14e');
  buf.rect(6, -16, 3, 3, '#e47aa8');
  buf.outline();
  contact(buf, { x: 0, y: 13, w: 16, h: 4 }, 0.24);
  return { base: sheet };
}

/** Snack vending machine with a lit showcase, a coin panel and a product outlet. */
export function vendingMachine(): BufFurniture {
  const sheet = floorSheet(1, 1, 24);
  const buf = sheet.buf;
  const bodyMat = ramp('#c94a52', 0.07);
  topFace(buf, { x: 0, y: -23, w: 16, h: 3 }, bodyMat);
  frontFace(buf, { x: 0, y: -20, w: 16, h: 36 }, bodyMat);
  buf.vline(0, -20, 15, bodyMat.lt);
  // Lit showcase with rows of snacks.
  const showcaseX = 2;
  const showcaseY = -18;
  const showcaseW = 9;
  const showcaseH = 22;
  buf.rect(showcaseX, showcaseY, showcaseW, showcaseH, '#fff7e0');
  const rnd = rngOf(7, 61);
  const snacks = ['#e05a5a', '#f2c14e', '#3f7fd8', '#4cae6a', '#ec8a3c', '#8d66cf', '#e47aa8'];
  for (let row = 0; row < 5; row++) {
    const y = showcaseY + 1 + row * 4;
    for (let k = 0; k < 3; k++) {
      const snack = pick(rnd, snacks);
      buf.rect(showcaseX + 1 + k * 3, y, 2, 3, snack);
      buf.set(showcaseX + 1 + k * 3, y, shade(snack, 0.2));
    }
    buf.hline(showcaseX, showcaseX + showcaseW - 1, y + 3, '#c9b98a');
  }
  glass(buf, { x: showcaseX, y: showcaseY, w: showcaseW, h: showcaseH }, { alpha: 0.18 });
  // Coin and button panel.
  buf.rect(12, -16, 3, 12, '#2f333d');
  buf.rect(13, -15, 1, 2, '#7fd0ff');
  for (let i = 0; i < 4; i++) buf.set(13, -11 + i * 2, '#d9dde3');
  buf.rect(12, -2, 3, 2, '#22262f');
  // Product outlet.
  buf.rect(2, 7, 9, 4, '#22262f');
  buf.hline(2, 10, 7, '#3a3f4b');
  buf.outline();
  contact(buf, { x: 0, y: 13, w: 16, h: 4 }, 0.26);
  sheet.rects = { glow: rectAt(sheet, showcaseX, showcaseY, showcaseW, showcaseH) };
  return { base: sheet };
}
