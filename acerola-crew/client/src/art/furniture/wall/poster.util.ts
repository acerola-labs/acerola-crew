// Wall poster in its six artworks (code, coffee, rocket, cat, bug, ship it).
// Drawing coordinates: x = 0 at the left edge of the wall section, y = 0 at the baseboard line.
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { type BufFurniture, wallSheet } from '../../core/sprite.util';
import type { Rect } from '../../api.type';
import { mug } from '../desk-items.util';
import { wallShadow } from './shadow.util';

type PosterKind = 'code' | 'coffee' | 'rocket' | 'cat' | 'bug' | 'ship_it';

/** Draws one poster artwork inside the frame; `art` is the printable area. */
type PosterArt = (buf: PixelBuf, art: Rect) => void;

function drawCoffeePoster(buf: PixelBuf, art: Rect): void {
  const { x: artX, y: artY, w: artW, h: artH } = art;
  buf.rect(artX, artY, artW, artH, '#f2d7b0');
  buf.rect(artX, artY + artH - 4, artW, 4, '#c98a52');
  mug(buf, artX + 3, artY + 5, '#e2604f');
  buf.set(artX + 4, artY + 3, '#ffffff');
  buf.set(artX + 5, artY + 2, '#ffffff');
  buf.set(artX + 4, artY + 1, '#ffffff');
  buf.hline(artX + 2, artX + 7, artY + artH - 2, '#f4efe2');
}

function drawRocketPoster(buf: PixelBuf, art: Rect): void {
  const { x: artX, y: artY, w: artW, h: artH } = art;
  buf.rect(artX, artY, artW, artH, '#24325a');
  for (const [starX, starY] of [
    [1, 2],
    [8, 1],
    [6, 5],
    [2, 9],
    [9, 8],
  ] as const)
    buf.set(artX + starX, artY + starY, '#f7e7a1');
  buf.rect(artX + 4, artY + 3, 2, 6, '#f4f2ee');
  buf.set(artX + 4, artY + 2, '#e05a5a');
  buf.set(artX + 5, artY + 2, '#e05a5a');
  buf.set(artX + 4, artY + 5, '#5bc0de');
  buf.set(artX + 3, artY + 8, '#e05a5a');
  buf.set(artX + 6, artY + 8, '#e05a5a');
  buf.rect(artX + 4, artY + 9, 2, 2, '#f2a03d');
  buf.set(artX + 4, artY + 11, '#f7d154');
  buf.hline(artX, artX + artW - 1, artY + artH - 1, '#3b4a7a');
}

function drawCatPoster(buf: PixelBuf, art: Rect): void {
  const { x: artX, y: artY, w: artW, h: artH } = art;
  buf.rect(artX, artY, artW, artH, '#f7c9d4');
  const fur = '#3a3f4b';
  buf.set(artX + 2, artY + 4, fur);
  buf.set(artX + 7, artY + 4, fur);
  buf.rect(artX + 2, artY + 5, 6, 5, fur);
  buf.set(artX + 3, artY + 7, '#f7d154');
  buf.set(artX + 6, artY + 7, '#f7d154');
  buf.set(artX + 4, artY + 8, '#e47aa8');
  buf.set(artX + 5, artY + 8, '#e47aa8');
  buf.hline(artX + 1, artX + 8, artY + artH - 2, '#e47aa8');
}

function drawBugPoster(buf: PixelBuf, art: Rect): void {
  const { x: artX, y: artY, w: artW, h: artH } = art;
  buf.rect(artX, artY, artW, artH, '#f7d154');
  const legs = '#3a3f4b';
  buf.rect(artX + 3, artY + 5, 4, 5, '#4cae6a');
  buf.vline(artX + 5, artY + 5, artY + 9, legs);
  buf.rect(artX + 4, artY + 3, 2, 2, legs);
  for (const dy of [5, 7, 9]) {
    buf.set(artX + 2, artY + dy, legs);
    buf.set(artX + 7, artY + dy, legs);
  }
  buf.line(artX + 1, artY + 1, artX + 8, artY + 12, '#e05a5a');
}

function drawShipItPoster(buf: PixelBuf, art: Rect): void {
  const { x: artX, y: artY, w: artW, h: artH } = art;
  buf.rect(artX, artY, artW, artH, '#bfe3f2');
  buf.rect(artX, artY + 9, artW, 5, '#3f7fd8');
  buf.hline(artX, artX + artW - 1, artY + 9, '#8fc8f0');
  buf.rect(artX + 2, artY + 7, 6, 2, '#e05a5a');
  buf.hline(artX + 3, artX + 6, artY + 9, '#a83232');
  buf.vline(artX + 5, artY + 1, artY + 6, '#6b4a32');
  buf.rect(artX + 6, artY + 2, 3, 2, '#f4f2ee');
  buf.set(artX + 1, artY + 2, '#f7d154');
}

/** Dark editor with coloured lines of code. */
function drawCodePoster(buf: PixelBuf, art: Rect): void {
  const { x: artX, y: artY, w: artW, h: artH } = art;
  buf.rect(artX, artY, artW, artH, '#1f2433');
  const colors = ['#ff79c6', '#8be9fd', '#f1fa8c', '#50fa7b', '#bd93f9'];
  for (let i = 0; i < 6; i++) buf.hline(artX + 1 + (i % 3), artX + 2 + ((i * 3) % 5) + 2, artY + 1 + i * 2, colors[i % colors.length]);
}

const POSTER_ARTS: Readonly<Record<PosterKind, PosterArt>> = {
  code: drawCodePoster,
  coffee: drawCoffeePoster,
  rocket: drawRocketPoster,
  cat: drawCatPoster,
  bug: drawBugPoster,
  ship_it: drawShipItPoster,
};

/** Poster of one tile with a dark frame; the artwork depends on the variant (code by default). */
export function poster(variant: string | undefined): BufFurniture {
  const sheet = wallSheet(1);
  const buf = sheet.buf;
  const frame = { x: 2, y: -28, w: 12, h: 16 };
  buf.rect(frame.x, frame.y, frame.w, frame.h, '#2f3440');
  const kind = (Object.keys(POSTER_ARTS) as PosterKind[]).find((candidate) => candidate === variant) ?? 'code';
  POSTER_ARTS[kind](buf, { x: frame.x + 1, y: frame.y + 1, w: frame.w - 2, h: frame.h - 2 });
  buf.outline();
  wallShadow(buf, { x: frame.x - 1, y: frame.y - 1, w: frame.w + 2, h: frame.h + 2 });
  return { base: sheet };
}
