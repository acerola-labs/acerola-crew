// Small shell-wait sprites drawn by the world itself: the "xN" badge on the hourglass and fallback versions of the new icons
// (hourglass, cobweb, rain) used only while the art module does not have them yet. Generated once (cached canvas), never per frame.
import type { IconName, Sprite } from '../../art/api.type';
import {
  BADGE_BACKGROUND,
  BADGE_EDGE,
  BADGE_FOREGROUND,
  BADGE_GLYPHS,
  ICON_OUTLINE,
  ICON_TEMPLATES,
  type IconTemplate,
} from './shell-sprites.data';

/** Glyph size and spacing of the badge digits, in px. */
const GLYPH_WIDTH = 3;
const GLYPH_HEIGHT = 5;
const GLYPH_ADVANCE = GLYPH_WIDTH + 1;
/** Badge padding and height, in px. */
const BADGE_PADDING = 2;
const BADGE_HEIGHT = 9;
/** Largest count the badge shows exactly; above it the text reads "x9+". */
const BADGE_MAX_COUNT = 9;

const badges = new Map<number, Sprite>();

/** A fresh canvas with pixel-art (non-smoothed) drawing. */
function createCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

/** Badge text: "x2" ... "x9", "x9+" above that. */
export function badgeText(count: number): string {
  return count > BADGE_MAX_COUNT ? '×9+' : `×${Math.max(0, Math.floor(count))}`;
}

/** Paints the dark rounded pill that holds the badge digits. */
function paintBadgePill(ctx: CanvasRenderingContext2D, width: number): void {
  ctx.fillStyle = BADGE_EDGE;
  ctx.fillRect(1, 0, width - 2, BADGE_HEIGHT);
  ctx.fillRect(0, 1, width, BADGE_HEIGHT - 2);
  ctx.fillStyle = BADGE_BACKGROUND;
  ctx.fillRect(1, 1, width - 2, BADGE_HEIGHT - 2);
}

/** Paints one glyph (rows of '0'/'1') with its top-left corner at column `left`. */
function paintGlyph(ctx: CanvasRenderingContext2D, rows: readonly string[], left: number): void {
  for (let row = 0; row < GLYPH_HEIGHT; row++) {
    for (let column = 0; column < GLYPH_WIDTH; column++)
      if (rows[row][column] === '1') ctx.fillRect(left + column, BADGE_PADDING + row, 1, 1);
  }
}

/** Builds the badge sprite for a (clamped) count. */
function buildBadge(count: number): Sprite {
  const glyphs = [...badgeText(count)];
  const width = glyphs.length * GLYPH_ADVANCE - 1 + BADGE_PADDING * 2;
  const { canvas, ctx } = createCanvas(width, BADGE_HEIGHT);
  paintBadgePill(ctx, width);
  ctx.fillStyle = BADGE_FOREGROUND;
  glyphs.forEach((glyph, index) => {
    const rows = BADGE_GLYPHS[glyph];
    if (rows) paintGlyph(ctx, rows, BADGE_PADDING + index * GLYPH_ADVANCE);
  });
  return { canvas, ax: 0, ay: BADGE_HEIGHT };
}

/**
 * The "xN" badge (dark pill with light digits) for when there is more than one shell. Anchored at the bottom-left corner
 * (ax = 0, ay = height).
 */
export function countBadge(count: number): Sprite {
  const key = Math.min(BADGE_MAX_COUNT + 1, Math.max(2, Math.floor(count)));
  let sprite = badges.get(key);
  if (!sprite) {
    sprite = buildBadge(key);
    badges.set(key, sprite);
  }
  return sprite;
}

// ------------------------------------------------------------------ fallback icons

const fallbacks = new Map<IconName, Sprite | null>();

/** Paints the 1 px outline: the 3x3 block around every filled pixel, drawn before the pixels themselves. */
function paintOutline(ctx: CanvasRenderingContext2D, template: IconTemplate): void {
  ctx.fillStyle = ICON_OUTLINE;
  template.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (template.palette[row[x]]) ctx.fillRect(x, y, 3, 3);
  });
}

/** Paints the filled pixels of the template, offset by the outline margin. */
function paintPixels(ctx: CanvasRenderingContext2D, template: IconTemplate): void {
  template.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = template.palette[row[x]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
  });
}

/** Builds the sprite of one template (with a 1 px margin all around for the outline). */
function buildIcon(template: IconTemplate): Sprite {
  const width = Math.max(...template.rows.map((row) => row.length));
  const height = template.rows.length;
  const { canvas, ctx } = createCanvas(width + 2, height + 2);
  if (template.outline !== false) paintOutline(ctx, template);
  paintPixels(ctx, template);
  return { canvas, ax: Math.floor((width + 2) / 2), ay: height + 2 };
}

/** Fallback icon (with a 1 px outline) or null if there is none for this name. */
export function fallbackIcon(name: IconName): Sprite | null {
  if (fallbacks.has(name)) return fallbacks.get(name)!;
  const template = ICON_TEMPLATES[name];
  const sprite = template && typeof document !== 'undefined' ? buildIcon(template) : null;
  fallbacks.set(name, sprite);
  return sprite;
}
