// Pure pixel art status icons (shown above the head). ASCII templates with an automatic outline.
import type { IconName } from './api.type';
import { PixelBuf } from './core/pixbuf.module';
import type { BufSprite } from './core/sprite.util';
import type { IconDef } from './icon-def.type';
import { BASIC_ICONS } from './icons-basic.data';
import { SOCIAL_ICONS } from './icons-social.data';
import { WAITING_ICONS } from './icons-waiting.data';

const ICONS: Readonly<Record<IconName, IconDef>> = { ...BASIC_ICONS, ...WAITING_ICONS, ...SOCIAL_ICONS };

/** Names of every available icon, in declaration order. */
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** Converts an opacity in the 0-1 range to a clamped 0-255 alpha byte. */
function alphaByte(opacity: number): number {
  return Math.round(Math.max(0, Math.min(1, opacity)) * 255);
}

/**
 * Transparent pixels reachable from the border by walking only over transparent ones (4-neighborhood).
 * The remaining transparent ones are "holes" enclosed by the drawing (diagonal lines also close them,
 * because the 4-neighborhood does not cross a diagonal step).
 */
function reachableFromBorder(data: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const pixel = y * w + x;
    if (seen[pixel] || data[pixel * 4 + 3] !== 0) return;
    seen[pixel] = 1;
    stack.push(pixel);
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  while (stack.length) {
    const pixel = stack.pop() as number;
    const x = pixel % w;
    const y = (pixel - x) / w;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }
  return seen;
}

/** Lowers the opacity of the pixels the outline just created (even lower inside holes), keeping the drawing untouched. */
function softenOutline(buf: PixelBuf, before: Uint8ClampedArray, def: IconDef): void {
  const outer = alphaByte(def.outlineAlpha ?? 1);
  const hole = alphaByte(def.holeOutlineAlpha ?? def.outlineAlpha ?? 1);
  const outside = reachableFromBorder(before, buf.w, buf.h);
  for (let pixel = 0; pixel < buf.w * buf.h; pixel++) {
    const alphaIndex = pixel * 4 + 3;
    if (before[alphaIndex] === 0 && buf.data[alphaIndex] > 0) buf.data[alphaIndex] = outside[pixel] ? outer : hole;
  }
}

/** Outlined icon sprite; the anchor is the bottom center. */
export function renderIcon(name: IconName): BufSprite {
  const def = ICONS[name];
  const w = Math.max(...def.rows.map((row) => row.length));
  const h = def.rows.length;
  const buf = new PixelBuf(w + 2, h + 2);
  buf.stamp(def.rows, 1, 1, def.pal);
  const soft = def.outlineAlpha !== undefined || def.holeOutlineAlpha !== undefined;
  const before = soft ? buf.data.slice() : null;
  buf.outline();
  // Only the pixels created by the outline get the reduced opacity.
  if (before) softenOutline(buf, before, def);
  return { buf, ax: Math.floor((w + 2) / 2), ay: h + 2 };
}

/** The raw icon templates (ASCII rows and palettes), for tests and tooling. */
export function iconTemplates(): Readonly<Record<IconName, IconDef>> {
  return ICONS;
}
