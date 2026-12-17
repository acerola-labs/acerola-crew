// The everyday screen programs: off, standby, screensaver, code editor and terminal.
import type { Rect } from '../../api.type';
import { mix } from '../../core/color/color.module';
import { bounce, h32, type Pen } from '../fill.util';

/** One diagonal stripe of the reflection on a switched-off screen. */
interface ReflectionStripe {
  dx: number;
  width: number;
  color: string;
}

const OFF_REFLECTION: readonly ReflectionStripe[] = [
  { dx: 0, width: 2, color: '#2f4569' },
  { dx: 2, width: 1, color: '#293c5e' },
  { dx: 5, width: 1, color: '#283b5b' },
];

/** Off: matte navy glass with a wide and a thin diagonal reflection (reads as a switched-off screen, not a black hole). */
export function drawOff(pen: Pen, box: Rect): void {
  const { x, y, w, h } = box;
  pen.ink('#22324f').rect(x, y, w, h);
  pen.ink('#2a3d5f').rect(x, y, w, 1);
  pen.ink('#1d2b45').rect(x, y + h - 1, w, 1);
  const reflectionStart = w - 3 - Math.floor(h / 3);
  for (let i = 0; i < h; i++) {
    const stripeX = x + reflectionStart - i;
    for (const stripe of OFF_REFLECTION) pen.ink(stripe.color).rect(stripeX + stripe.dx, y + i, stripe.width, 1);
  }
}

const STANDBY_BANDS = ['#2d63ad', '#285a9f', '#235192', '#1f4884'];
/** The standby logo brightness over its slow "breathing" cycle. */
const STANDBY_LOGO_PULSE = ['#9fcaf5', '#b7d8f8', '#d3e8fb', '#b7d8f8'];

/** Standby: banded blue background plus a diamond logo that "breathes" slowly. */
export function drawStandby(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  const bandCount = STANDBY_BANDS.length;
  for (let i = 0; i < h; i++) pen.ink(STANDBY_BANDS[Math.min(bandCount - 1, Math.floor((i * bandCount) / h))]).rect(x, y + i, w, 1);
  pen.ink('#3a74c0').rect(x, y, w, 1);
  const cx = x + Math.floor((w - 1) / 2);
  const cy = y + Math.floor((h - 1) / 2) - (h >= 9 ? 1 : 0);
  pen.ink(STANDBY_LOGO_PULSE[(Math.floor(time / 700) + (seed % 3)) % 4]);
  pen.rect(cx, cy - 1, 1, 1);
  pen.rect(cx - 1, cy, 1, 1);
  pen.rect(cx + 1, cy, 1, 1);
  pen.rect(cx, cy + 1, 1, 1);
  pen.ink('#6aa6e6').rect(cx, cy, 1, 1);
  // Small bar under the logo (the "touch to enter" field).
  if (h >= 7) pen.ink('#4f86c9').rect(cx - 2, cy + 3, 5, 1);
}

const IDLE_BALL_COLORS = ['#7fd0ff', '#ff9ad5', '#9be59b', '#ffd36b'];

/** Screensaver: soft gradient with a small colored ball bouncing around. */
export function drawIdle(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  for (let i = 0; i < h; i++) pen.ink(mix('#1b2a4a', '#2c1f4a', i / h)).rect(x, y + i, w, 1);
  const ballX = bounce(time / 140 + (seed % 17), Math.max(1, w - 2));
  const ballY = bounce(time / 190 + (seed % 11), Math.max(1, h - 2));
  const hue = Math.floor(time / 900 + seed) % 4;
  pen.ink(IDLE_BALL_COLORS[hue]).rect(x + ballX, y + ballY, 2, 2);
}

const SYNTAX_COLORS = ['#ff79c6', '#8be9fd', '#f1fa8c', '#50fa7b', '#bd93f9', '#ffb86c', '#f8f8f2'] as const;

/** Paints the colored tokens of one code line; returns the x where the line ends, or null for a blank line. */
function drawCodeTokens(pen: Pen, box: Rect, hash: number, rowY: number): number | null {
  const { x, w } = box;
  let cx = x + 3 + (hash % 4);
  const tokens = 1 + ((hash >>> 3) % 3);
  if ((hash >>> 7) % 7 === 0) return null;
  for (let k = 0; k < tokens && cx < x + w - 1; k++) {
    const tokenWidth = 1 + ((hash >>> (9 + k * 4)) % 4);
    pen.ink(SYNTAX_COLORS[(hash >>> (5 + k * 3)) % SYNTAX_COLORS.length]).rect(cx, rowY, Math.min(tokenWidth, x + w - 1 - cx), 1);
    cx += tokenWidth + 1;
  }
  return cx;
}

/** Code editor: dark background, a gutter and colored token lines scrolling up, with a blinking cursor on the last line. */
export function drawCode(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#1d2130').rect(x, y, w, h);
  pen.ink('#252a3c').rect(x, y, Math.min(2, w), h);
  const rows = Math.floor(h / 2);
  const scroll = Math.floor(time / 420 + (seed % 50));
  for (let i = 0; i < rows; i++) {
    const rowY = y + i * 2 + 1;
    if (rowY >= y + h) break;
    pen.ink('#4a5170').rect(x, rowY, 1, 1);
    const lineEnd = drawCodeTokens(pen, box, h32(seed, scroll + i), rowY);
    const cursorVisible = Math.floor(time / 500) % 2 === 0;
    if (lineEnd !== null && i === rows - 1 && cursorVisible && lineEnd < x + w) pen.ink('#f8f8f2').rect(lineEnd, rowY, 1, 1);
  }
}

/** Length (in pixels) of the n-th line a terminal "types"; depends only on the seed and the line number. */
function terminalLineLength(seed: number, width: number, line: number): number {
  return 2 + (h32(seed, line) % Math.max(2, width - 4));
}

/** One terminal row: green prompt, text of `length` pixels (brighter while it is the line being typed) and the blinking cursor. */
function drawTerminalRow(pen: Pen, box: Rect, row: { y: number; length: number; current: boolean }, time: number): void {
  const { x, w } = box;
  pen.ink('#5cff7a').rect(x + 1, row.y, 1, 1);
  pen.ink(row.current ? '#8ef0a0' : '#3fae5c').rect(x + 3, row.y, Math.min(row.length, w - 4), 1);
  if (row.current && Math.floor(time / 450) % 2 === 0) pen.ink('#d6ffe0').rect(x + 3 + Math.min(row.length, w - 5), row.y, 1, 1);
}

/**
 * Terminal: the current line "types" itself little by little and the previous ones stay dimmer. Each line owns a FIXED window of
 * steps (the longest possible line plus a pause), so the current line comes straight out of `step` in O(1): the cost per frame
 * depends only on the screen size, never on the value of `time` (the world passes Date.now(), ~1.8e12 ms). Short lines keep a
 * blinking cursor at the end.
 */
export function drawTerminal(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#0c120f').rect(x, y, w, h);
  const rows = Math.floor((h - 1) / 2);
  const step = Math.floor(time / 260) + (seed % 40);
  const slot = Math.max(2, w - 4) + 3;
  const currentLine = Math.floor(step / slot);
  const typed = Math.min(terminalLineLength(seed, w, currentLine), step - currentLine * slot);
  for (let i = 0; i < rows; i++) {
    const line = currentLine - (rows - 1) + i;
    if (line < 0) continue;
    const current = line === currentLine;
    drawTerminalRow(pen, box, { y: y + 1 + i * 2, length: current ? typed : terminalLineLength(seed, w, line), current }, time);
  }
}
