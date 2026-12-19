// The word banners the TV flashes over a scene ("GOL", "KO"): pixel letters on a dark strip, centered on the screen.
import type { Rect } from '../../api.type';
import type { Pen } from '../fill.util';
import { GLYPHS } from './glyphs.data';

/** Width of one letter cell: 3 pixels of glyph plus 1 of spacing. */
const LETTER_ADVANCE = 4;
const GLYPH_HEIGHT = 5;

/** Paints one glyph row as runs of consecutive lit pixels (a single fill per run). */
function drawGlyphRow(pen: Pen, row: string, origin: { x: number; y: number }): void {
  let start = 0;
  while (start < row.length) {
    if (row[start] !== '#') {
      start++;
      continue;
    }
    let end = start;
    while (end < row.length && row[end] === '#') end++;
    pen.rect(origin.x + start, origin.y, end - start, 1);
    start = end;
  }
}

/** Paints a word of pixel letters with its top-left corner at (x, y). */
function drawWord(pen: Pen, word: string, x: number, y: number): void {
  for (let i = 0; i < word.length; i++) {
    const glyph = GLYPHS[word[i]];
    if (!glyph) continue;
    for (let row = 0; row < glyph.length; row++) drawGlyphRow(pen, glyph[row], { x: x + i * LETTER_ADVANCE, y: y + row });
  }
}

/** Draws a word centered on the screen over a dark strip (readable above any scene). */
export function drawBanner(pen: Pen, word: string, box: Rect, color: string): void {
  const { x, y, w, h } = box;
  const wordWidth = word.length * LETTER_ADVANCE - 1;
  const left = x + Math.floor((w - wordWidth) / 2);
  const top = y + Math.floor((h - GLYPH_HEIGHT) / 2);
  pen.ink('rgba(12,16,28,0.78)').rect(left - 2, top - 1, wordWidth + 4, 7);
  pen.ink(color);
  drawWord(pen, word, left, top);
}
