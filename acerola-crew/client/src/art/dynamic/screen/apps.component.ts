// Screen programs that look like everyday apps: browser, search, chat, documents, task list and the amber alert.
import type { Rect } from '../../api.type';
import { mix } from '../../core/color/color.module';
import { h32, type Pen } from '../fill.util';

const BROWSER_ACCENTS = ['#5b8fe0', '#4cae6a', '#e2604f', '#8d66cf'];

/** One line of the scrolling web page: a heading bar, a text line or a card, depending on where it falls in the 12-line cycle. */
function drawBrowserLine(pen: Pen, box: Rect, line: { row: number; y: number }, accent: string): void {
  const { x, w } = box;
  const phase = line.row % 6;
  if (phase < 3) {
    if (line.row % 12 < 3) pen.ink(accent).rect(x + 1, line.y, Math.max(1, Math.floor(w * 0.45)), 1);
    else pen.ink(phase === 0 ? '#9aa5b5' : '#c8cfd9').rect(x + 1, line.y, Math.max(1, w - 2 - (line.row % 5)), 1);
  } else if (phase === 3) {
    pen.ink(mix(accent, '#ffffff', 0.55)).rect(x + 1, line.y, Math.floor(w / 2) - 1, 2);
    pen.ink('#c8cfd9').rect(x + Math.floor(w / 2) + 1, line.y, Math.ceil(w / 2) - 2, 1);
  }
}

/** Browser: window bar with traffic-light dots and a scrolling page of headings, text lines and cards. */
export function drawBrowser(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#f3f5f8').rect(x, y, w, h);
  pen.ink('#d5dbe4').rect(x, y, w, 2);
  pen.ink('#ff6b6b').rect(x + 1, y, 1, 1);
  if (w > 6) pen.ink('#f7c948').rect(x + 3, y, 1, 1);
  if (w > 8) pen.ink('#ffffff').rect(x + 5, y + 1, w - 6, 1);
  const scroll = Math.floor(time / 900 + (seed % 9)) % 4;
  const accent = BROWSER_ACCENTS[seed % 4];
  for (let i = 0; i < h - 3; i++) drawBrowserLine(pen, box, { row: i + scroll, y: y + 3 + i }, accent);
}

/** Search: results page with a search bar, a magnifier and result lines, one of them highlighted in turn. */
export function drawSearch(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#ffffff').rect(x, y, w, h);
  pen.ink('#e3e8ef').rect(x + 1, y + 1, w - 2, 2);
  pen.ink('#ffffff').rect(x + 2, y + 1, Math.max(1, w - 6), 1);
  pen.ink('#3f7fd8');
  pen.rect(x + w - 3, y + 1, 1, 1);
  pen.rect(x + w - 2, y + 2, 1, 1);
  const selected = Math.floor(time / 700 + (seed % 5)) % 3;
  for (let i = 0; i < 3; i++) {
    const rowY = y + 4 + i * 3;
    if (rowY + 1 >= y + h) break;
    if (i === selected) pen.ink('#eef4ff').rect(x, rowY - 1, w, 3);
    pen.ink('#3f7fd8').rect(x + 1, rowY, Math.max(1, w - 4 - ((seed + i) % 4)), 1);
    pen.ink('#b6bfcc').rect(x + 1, rowY + 1, Math.max(1, w - 6 + ((seed + i) % 3)), 1);
  }
}

/** Chat: alternating speech bubbles that scroll up, plus the blinking "typing" dots in the corner. */
export function drawChat(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#eef1f6').rect(x, y, w, h);
  const step = Math.floor(time / 1100 + (seed % 13));
  const bubbles = Math.floor(h / 3);
  for (let i = 0; i < bubbles; i++) {
    const hash = h32(seed, step + i);
    const mine = (hash & 1) === 1;
    const bubbleWidth = Math.max(3, Math.min(w - 3, 4 + ((hash >>> 2) % Math.max(1, w - 5))));
    const bubbleY = y + h - 3 - (bubbles - 1 - i) * 3;
    if (bubbleY < y) continue;
    pen.ink(mine ? '#5b8fe0' : '#d6dce6').rect(mine ? x + w - 1 - bubbleWidth : x + 1, bubbleY, bubbleWidth, 2);
  }
  // "Typing" indicator.
  const activeDot = Math.floor(time / 250) % 3;
  for (let k = 0; k < 3; k++) pen.ink(k === activeDot ? '#5b6b85' : '#b8c2d2').rect(x + 2 + k * 2, y + 1, 1, 1);
}

/** Documents: a white page on a grey desk with a dark title and scrolling text lines of varying length. */
export function drawDocs(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#e9edf2').rect(x, y, w, h);
  pen.ink('#ffffff').rect(x + 1, y, w - 2, h);
  const scroll = Math.floor(time / 1500 + (seed % 7)) % 3;
  pen.ink('#2b2f3b').rect(x + 2, y + 1, Math.max(1, Math.floor(w * 0.5)), 1);
  for (let i = 0; i < h - 3; i++) {
    const row = i + scroll;
    if (row % 4 === 3) continue;
    pen.ink(row % 4 === 0 ? '#7d8796' : '#b9c1cd').rect(x + 2, y + 3 + i, Math.max(1, w - 4 - (h32(seed, row) % 4)), 1);
  }
}

/** Tasks: a checklist whose items get ticked off one by one and then reset. */
export function drawTasks(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#fffaf0').rect(x, y, w, h);
  const rows = Math.floor((h - 1) / 2);
  const doneCount = Math.floor(time / 900 + (seed % 6)) % (rows + 2);
  for (let i = 0; i < rows; i++) {
    const rowY = y + 1 + i * 2;
    const done = i < doneCount;
    pen.ink(done ? '#3fae5c' : '#b9c1cd').rect(x + 1, rowY, 1, 1);
    pen.ink(done ? '#a8d8b3' : '#8b95a5').rect(x + 3, rowY, Math.max(1, w - 5 - ((seed + i) % 3)), 1);
  }
}

/** Alert: the screen blinks amber with a dark exclamation mark. */
export function drawAlert(pen: Pen, box: Rect, time: number): void {
  const { x, y, w, h } = box;
  const lit = Math.floor(time / 380) % 2 === 0;
  pen.ink(lit ? '#f2b33d' : '#8a5a12').rect(x, y, w, h);
  const cx = x + Math.floor(w / 2);
  const cy = y + Math.floor(h / 2);
  pen.ink(lit ? '#3a2a08' : '#f7d27a');
  pen.rect(cx, cy - 2, 1, 3);
  pen.rect(cx, cy + 2, 1, 1);
  if (h >= 9) {
    pen.rect(cx - 1, cy - 3, 3, 1);
    pen.rect(cx, cy - 4, 1, 1);
  }
}
