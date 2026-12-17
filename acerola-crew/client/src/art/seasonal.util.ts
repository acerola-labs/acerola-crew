// Procedural pixel art decorations. Same scale as the office furniture.
import { PixelBuf } from './core/pixbuf/pixbuf.module';
import type { BufSprite } from './core/sprite.util';

/** Seasonal decoration kinds that can be rendered. */
export type SeasonalProp = 'tree' | 'gift' | 'pumpkin' | 'ghost' | 'wreath' | 'bat';

const PROP_WIDTH = 40;
const PROP_HEIGHT = 64;
const SHADOW_COLOR = '#252c39';

/** Draws one prop into the buffer (before the outline pass). */
type PropPainter = (buf: PixelBuf) => void;

function paintTree(buf: PixelBuf): void {
  buf.shadow(20, 59, 17, 3, SHADOW_COLOR, 0.22);
  buf.rect(17, 49, 6, 9, '#80573d');
  for (let row = 0; row < 4; row++) {
    const y = 13 + row * 8;
    const half = 6 + row * 3;
    buf.rect(20 - half, y, half * 2 + 1, 9, '#245644');
    buf.rect(22 - half, y, half * 2 - 4, 6, '#387956');
    buf.rect(22 - half, y + 1, half - 1, 3, '#4d9361');
  }
  paintTreeTopAndOrnaments(buf);
  paintTreeGifts(buf);
}

function paintTreeTopAndOrnaments(buf: PixelBuf): void {
  buf.vline(20, 5, 13, '#ffe0a0');
  buf.hline(16, 24, 9, '#ffe0a0');
  buf.rect(18, 7, 5, 5, '#ffc45d');
  for (const [x, y] of [
    [16, 20],
    [24, 24],
    [13, 31],
    [25, 36],
    [9, 42],
    [20, 43],
    [31, 44],
  ]) {
    buf.rect(x, y, 3, 3, '#e05250');
    buf.set(x, y, '#ffb27b');
  }
  for (const [x, y] of [
    [21, 17],
    [15, 26],
    [23, 30],
    [15, 38],
    [26, 42],
    [11, 47],
  ]) {
    buf.rect(x, y, 2, 2, '#ffe8b2');
  }
}

function paintTreeGifts(buf: PixelBuf): void {
  buf.rect(3, 52, 10, 8, '#a82d42');
  buf.rect(6, 51, 2, 9, '#e5c17b');
  buf.rect(3, 54, 10, 1, '#e5c17b');
  buf.rect(26, 51, 10, 9, '#e6b357');
  buf.rect(30, 50, 2, 10, '#b33549');
  buf.rect(26, 54, 10, 1, '#b33549');
}

function paintGift(buf: PixelBuf): void {
  buf.shadow(20, 59, 9, 2, SHADOW_COLOR, 0.2);
  buf.rect(11, 49, 17, 11, '#bf3849');
  buf.rect(11, 49, 17, 3, '#e35a58');
  buf.rect(18, 49, 3, 11, '#efd1a0');
  buf.rect(11, 54, 17, 2, '#efd1a0');
  buf.rect(14, 46, 5, 3, '#e8b860');
  buf.rect(21, 46, 5, 3, '#e8b860');
}

function paintPumpkin(buf: PixelBuf): void {
  buf.shadow(20, 59, 11, 2, SHADOW_COLOR, 0.2);
  buf.rect(18, 41, 3, 6, '#557342');
  buf.rect(11, 46, 18, 14, '#c56832');
  buf.rect(8, 49, 24, 8, '#e18b39');
  buf.rect(13, 46, 4, 13, '#f0a647');
  buf.rect(23, 47, 3, 12, '#f0a647');
  buf.rect(12, 50, 4, 3, '#523347');
  buf.rect(24, 50, 4, 3, '#523347');
  buf.rect(17, 56, 7, 2, '#523347');
  buf.set(13, 51, '#ffd680');
  buf.set(25, 51, '#ffd680');
  buf.hline(18, 22, 56, '#ffd680');
}

function paintGhost(buf: PixelBuf): void {
  buf.rect(15, 39, 10, 3, '#e0dae9');
  buf.rect(12, 42, 16, 15, '#e0dae9');
  buf.rect(14, 41, 11, 15, '#fff4ed');
  buf.rect(10, 47, 4, 4, '#e0dae9');
  buf.rect(26, 47, 4, 4, '#e0dae9');
  for (const x of [12, 18, 24]) buf.rect(x, 56, 4, 3, '#e0dae9');
  buf.rect(16, 46, 2, 3, '#574563');
  buf.rect(23, 46, 2, 3, '#574563');
  buf.rect(19, 51, 3, 2, '#574563');
}

function paintWreath(buf: PixelBuf): void {
  buf.rect(12, 39, 16, 4, '#347653');
  buf.rect(10, 43, 5, 10, '#245644');
  buf.rect(25, 43, 5, 10, '#347653');
  buf.rect(13, 53, 15, 4, '#245644');
  for (const [x, y] of [
    [14, 41],
    [26, 47],
    [12, 50],
    [23, 54],
  ])
    buf.rect(x, y, 2, 2, '#e45c58');
  buf.rect(15, 55, 4, 4, '#c93945');
  buf.rect(21, 55, 4, 4, '#c93945');
  buf.rect(19, 54, 2, 4, '#f07368');
}

function paintBat(buf: PixelBuf): void {
  buf.rect(18, 51, 5, 6, '#47344f');
  buf.rect(10, 50, 9, 4, '#47344f');
  buf.rect(22, 50, 9, 4, '#47344f');
  buf.rect(7, 48, 4, 4, '#47344f');
  buf.rect(30, 48, 4, 4, '#47344f');
  buf.rect(13, 53, 3, 3, '#47344f');
  buf.rect(25, 53, 3, 3, '#47344f');
  buf.set(19, 52, '#f5b95f');
  buf.set(21, 52, '#f5b95f');
}

const PAINTERS: Readonly<Record<SeasonalProp, PropPainter>> = {
  tree: paintTree,
  gift: paintGift,
  pumpkin: paintPumpkin,
  ghost: paintGhost,
  wreath: paintWreath,
  bat: paintBat,
};

/** Renders a seasonal decoration as an outlined sprite anchored at the bottom center. */
export function renderSeasonalProp(kind: SeasonalProp): BufSprite {
  const buf = new PixelBuf(PROP_WIDTH, PROP_HEIGHT);
  PAINTERS[kind](buf);
  buf.outline();
  return { buf, ax: 20, ay: 60 };
}
