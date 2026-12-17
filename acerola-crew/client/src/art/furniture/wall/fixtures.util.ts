// Wall fixtures: window, TV, light switch, elevator and door frame.
// Drawing coordinates: x = 0 at the left edge of the wall section, y = 0 at the baseboard line; the wall face
// goes from y = -32 (top, with the cap down to -28) to 0.
import { ramp } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, rectAt, wallSheet } from '../../core/sprite.util';
import { wallShadow } from './shadow.util';

/** Two-tile window with a white frame (the glass region is dynamic). */
export function windowItem(): BufFurniture {
  const sheet = wallSheet(2);
  const buf = sheet.buf;
  const frame = ramp('#f4f4f1', 0.05);
  const x = 2;
  const y = -27;
  const w = 28;
  const h = 19;
  // Frame (the glass stays transparent: the world draws the sky first).
  buf.rect(x, y, w, 2, frame.lt);
  buf.rect(x, y + h - 2, w, 2, frame.base);
  buf.rect(x, y, 2, h, frame.lt);
  buf.rect(x + w - 2, y, 2, h, frame.base);
  buf.hline(x, x + w - 1, y, frame.hi);
  buf.vline(x + w - 1, y, y + h - 1, frame.dk);
  // Mullions.
  buf.rect(x + 13, y + 2, 2, h - 4, frame.base);
  buf.vline(x + 14, y + 2, y + h - 3, frame.dk);
  buf.hline(x + 2, x + w - 3, y + 2, 'rgba(40,50,70,0.25)');
  // Glass: only semi-transparent reflections.
  const glassX = x + 2;
  const glassY = y + 2;
  const glassW = w - 4;
  const glassH = h - 4;
  for (const off of [3, 16]) {
    buf.line(glassX + off + 6, glassY, glassX + off, glassY + glassH - 1, 'rgba(255,255,255,0.28)');
    buf.line(glassX + off + 7, glassY, glassX + off + 1, glassY + glassH - 1, 'rgba(255,255,255,0.16)');
  }
  // Sill.
  buf.rect(x - 1, y + h, w + 2, 2, frame.lt);
  buf.hline(x - 1, x + w, y + h, frame.hi);
  buf.hline(x - 1, x + w, y + h + 1, frame.dk);
  buf.outline();
  wallShadow(buf, { x: x - 1, y, w: w + 2, h: h + 3 });
  sheet.rects = { glass: rectAt(sheet, glassX, glassY, glassW, glassH) };
  return { base: sheet };
}

/** Wall-mounted TV (the screen region is dynamic). */
export function television(): BufFurniture {
  const sheet = wallSheet(2);
  const buf = sheet.buf;
  const x = 1;
  const y = -27;
  const w = 30;
  const h = 18;
  buf.rect(x, y, w, h, '#23262f');
  buf.hline(x, x + w - 1, y, '#3a3f4b');
  buf.hline(x, x + w - 1, y + h - 1, '#15171d');
  buf.rect(x + 1, y + 1, w - 2, h - 3, '#151b26');
  buf.line(x + 20, y + 1, x + 12, y + h - 3, 'rgba(255,255,255,0.08)');
  buf.line(x + 22, y + 1, x + 14, y + h - 3, 'rgba(255,255,255,0.05)');
  buf.set(x + w - 3, y + h - 2, '#e05a5a');
  buf.outline();
  wallShadow(buf, { x: x - 1, y: y - 1, w: w + 2, h: h + 2 });
  sheet.rects = { tv: rectAt(sheet, x + 1, y + 1, w - 2, h - 3) };
  return { base: sheet };
}

/** Wall light switch, on (default) or off. */
export function lightSwitch(variant: string | undefined): BufFurniture {
  const sheet = wallSheet(1);
  const buf = sheet.buf;
  const isOn = (variant ?? 'on') === 'on';
  buf.rect(6, -19, 5, 7, '#f6f6f3');
  buf.hline(6, 10, -19, '#ffffff');
  buf.vline(10, -19, -13, '#d3d6dc');
  buf.hline(6, 10, -13, '#c9cdd4');
  buf.rect(7, -17, 3, 3, isOn ? '#e9ebee' : '#d5d8de');
  buf.hline(7, 9, isOn ? -17 : -15, isOn ? '#ffffff' : '#b9bec7');
  buf.hline(7, 9, isOn ? -15 : -17, isOn ? '#c3c8d0' : '#f4f5f7');
  buf.set(8, -18, isOn ? '#7be08a' : '#9aa1ad');
  buf.outline();
  return { base: sheet };
}

const ELEVATOR_FRAME = ramp('#aeb6c2', 0.06);
const ELEVATOR_DOOR = ramp('#c9d0d9', 0.05);
/** Cabin interior rectangle. */
const CABIN = { x: 3, y: -23, w: 26, h: 23 };
/** Width of one door leaf when closed. */
const DOOR_LEAF_WIDTH = 13;
/** How many pixels each leaf retreats per state. */
const DOOR_STEP = 3;
const MAX_ELEVATOR_STATE = 4;

/** Brushed steel frame with its top and side highlights. */
function drawElevatorFrame(buf: PixelBuf): void {
  buf.rect(0, -28, 32, 28, ELEVATOR_FRAME.base);
  buf.hline(0, 31, -28, ELEVATOR_FRAME.hi);
  buf.vline(0, -28, -1, ELEVATOR_FRAME.lt);
  buf.vline(31, -28, -1, ELEVATOR_FRAME.dk);
}

/** Floor indicator panel above the doors: lit arrows and display when the car is moving. */
function drawElevatorIndicator(buf: PixelBuf, lit: boolean): void {
  buf.rect(10, -27, 12, 3, '#22262f');
  buf.set(13, -26, lit ? '#5fd07a' : '#3b4a3f');
  buf.set(12, -25, lit ? '#5fd07a' : '#3b4a3f');
  buf.set(14, -25, lit ? '#5fd07a' : '#3b4a3f');
  buf.rect(16, -26, 4, 1, lit ? '#f2c14e' : '#4a4535');
}

/** Cabin interior: warm light, back wall and handrail. */
function drawElevatorCabin(buf: PixelBuf): void {
  const { x, y, w, h } = CABIN;
  buf.rect(x, y, w, h, '#f3e2bf');
  buf.rect(x, y, w, 3, '#fff3d6');
  buf.rect(x + 2, y + 3, w - 4, h - 7, '#e4caa0');
  buf.hline(x + 2, x + w - 3, y + 12, '#b9c0ca');
  buf.rect(x, y + h - 4, w, 4, '#b89a72');
  buf.hline(x, x + w - 1, y + h - 4, '#a5865f');
}

/** One sliding door leaf starting at column left with the given width. */
function drawDoorLeaf(buf: PixelBuf, left: number, width: number): void {
  if (width <= 0) return;
  const { y, h } = CABIN;
  buf.rect(left, y, width, h, ELEVATOR_DOOR.base);
  buf.hline(left, left + width - 1, y, ELEVATOR_DOOR.hi);
  buf.vline(left, y, y + h - 1, ELEVATOR_DOOR.lt);
  buf.vline(left + width - 1, y, y + h - 1, ELEVATOR_DOOR.dk);
  for (let k = 2; k < width - 1; k += 4) buf.vline(left + k, y + 2, y + h - 3, 'rgba(255,255,255,0.18)');
}

/** Elevator on the wall; state 0 = closed doors, 4 = fully open (each leaf retreats 3px per state). */
export function elevator(state: number): BufFurniture {
  const sheet = wallSheet(2, 2);
  const buf = sheet.buf;
  const opening = Math.max(0, Math.min(MAX_ELEVATOR_STATE, Math.round(state)));
  const lit = opening > 0;
  drawElevatorFrame(buf);
  drawElevatorIndicator(buf, lit);
  drawElevatorCabin(buf);
  const open = opening * DOOR_STEP;
  drawDoorLeaf(buf, CABIN.x, DOOR_LEAF_WIDTH - open);
  drawDoorLeaf(buf, CABIN.x + DOOR_LEAF_WIDTH + open, DOOR_LEAF_WIDTH - open);
  if (opening === 0) buf.vline(CABIN.x + DOOR_LEAF_WIDTH, CABIN.y, CABIN.y + CABIN.h - 1, ELEVATOR_DOOR.dd);
  // Side button panel.
  buf.rect(29, -15, 2, 4, '#22262f');
  buf.set(29, -14, lit ? '#f2c14e' : '#6b7282');
  buf.set(29, -12, '#6b7282');
  buf.outline();
  return { base: sheet };
}

/** Door frame mounted on the wall. */
export function doorFrame(): BufFurniture {
  const sheet = wallSheet(2, 3);
  const buf = sheet.buf;
  const trim = ramp('#f2f1ed', 0.05);
  // Side jambs and lintel.
  buf.rect(-2, -27, 3, 27, trim.base);
  buf.vline(-2, -27, -1, trim.hi);
  buf.vline(0, -26, -1, trim.dk);
  buf.rect(31, -27, 3, 27, trim.base);
  buf.vline(31, -26, -1, trim.dk);
  buf.vline(33, -27, -1, trim.dd);
  buf.rect(-2, -30, 36, 3, trim.lt);
  buf.hline(-2, 33, -30, trim.hi);
  buf.hline(1, 30, -27, 'rgba(30,34,52,0.35)');
  buf.outline();
  return { base: sheet };
}
