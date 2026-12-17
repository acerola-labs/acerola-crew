// The "progress" screen: a terminal waiting for a command to finish, with a filling progress bar, a spinner and a blinking cursor.
// Everything is O(1) per frame (it only depends on the screen size), like the other screen programs.
import type { Rect } from '../../api.type';
import { frac, h32, type Pen } from '../fill.util';

/** Screens at least this tall also show two lines of earlier output (e.g. the TV). */
const TALL_SCREEN_HEIGHT = 13;
/** Screens shorter than this get a one-pixel bar and the spinner lower down. */
const TINY_SCREEN_HEIGHT = 9;
/** The bar fills during this fraction of the cycle and stays full (blinking) for the rest. */
const BAR_FILL_PORTION = 0.85;

/** Offsets of the 3x3 spinner ring, in the order the head travels around it. */
const SPINNER_RING = [
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
  [0, 0],
] as const;
/** Spinner colors by how far a pixel is behind the head (head first); older pixels use the last color. */
const SPINNER_TRAIL = ['#9ff3ff', '#4fb8d6', '#2b6f86'];
const SPINNER_COLD = '#173a45';

/** Width of a dim text line: `base` plus a seeded part, clamped to the screen. */
function progressTextLength(width: number, line: { base: number; slack: number; hash: number }): number {
  return Math.max(1, Math.min(width - 5, line.base + (line.hash % Math.max(1, width - line.slack))));
}

/** The command line on top (prompt + dim text) and, on tall screens, two lines of earlier output below it. */
function drawProgressText(pen: Pen, box: Rect, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#5cff7a').rect(x + 1, y + 1, 1, 1);
  pen.ink('#3c8f57').rect(x + 3, y + 1, progressTextLength(w, { base: 4, slack: 7, hash: h32(seed, 1) }), 1);
  if (h < TALL_SCREEN_HEIGHT) return;
  pen.ink('#2a5c3c');
  pen.rect(x + 3, y + 3, progressTextLength(w, { base: 3, slack: 6, hash: h32(seed, 2) }), 1);
  pen.rect(x + 3, y + 5, progressTextLength(w, { base: 2, slack: 6, hash: h32(seed, 3) }), 1);
}

/** The bar: brackets at both ends, a dark track, a green fill with a light top and a bright tip while it is still filling. */
function drawProgressBar(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  const barY = h >= TALL_SCREEN_HEIGHT ? y + h - 7 : y + 3;
  const barHeight = h < TINY_SCREEN_HEIGHT ? 1 : 2;
  const inner = Math.max(1, w - 4);
  pen.ink('#7d8ea0');
  pen.rect(x + 1, barY, 1, barHeight);
  pen.rect(x + w - 2, barY, 1, barHeight);
  pen.ink('#163322').rect(x + 2, barY, inner, barHeight);
  const period = 3400 + (seed % 5) * 300; // each monitor's cycle is slightly different
  const phase = frac((time + (seed % 997) * 37) / period);
  const full = phase >= BAR_FILL_PORTION;
  const filled = full ? inner : Math.floor((phase / BAR_FILL_PORTION) * (inner + 1));
  if (filled <= 0) return;
  const blink = full && Math.floor(time / 160) % 2 === 0;
  pen.ink(blink ? '#b9ffca' : '#3ccf63').rect(x + 2, barY, filled, barHeight);
  if (barHeight > 1) pen.ink(blink ? '#e4ffe9' : '#7cf09a').rect(x + 2, barY, filled, 1);
  if (!full) pen.ink('#d8ffe2').rect(x + 1 + filled, barY, 1, barHeight);
}

/** The 3x3 spinner ring with a bright head and a fading trail, the growing "..." dots and the block cursor beside it. */
function drawProgressSpinner(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  const spinnerY = h < TINY_SCREEN_HEIGHT ? y + h - 3 : y + h - 4;
  if (spinnerY + 2 >= y + h) return;
  const head = Math.floor(time / 110 + (seed % 8)) % 8;
  for (let k = 0; k < SPINNER_RING.length; k++) {
    const age = (head - k + 8) % 8;
    pen.ink(SPINNER_TRAIL[age] ?? SPINNER_COLD).rect(x + 1 + SPINNER_RING[k][0], spinnerY + SPINNER_RING[k][1], 1, 1);
  }
  const dots = Math.floor(time / 420 + (seed % 3)) % 4;
  for (let k = 0; k < dots && 5 + k * 2 < w - 2; k++) pen.ink('#3c8f57').rect(x + 5 + k * 2, spinnerY + 2, 1, 1);
  if (Math.floor(time / 500) % 2 === 0 && w > 11) pen.ink('#d6ffe0').rect(x + 11, spinnerY + 1, 1, 2);
}

/** Progress: dark terminal waiting for a command, with a bar that fills and restarts, a spinner and a blinking cursor. */
export function drawProgress(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#0b1210').rect(x, y, w, h);
  pen.ink('#0f1916').rect(x, y + h - 1, w, 1);
  drawProgressText(pen, box, seed);
  drawProgressBar(pen, box, time, seed);
  drawProgressSpinner(pen, box, time, seed);
}
