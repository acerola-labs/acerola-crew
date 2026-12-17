// Soft shadow that wall-mounted items cast on the wall.
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import type { Rect } from '../../api.type';

const WALL_SHADOW = 'rgba(30,34,52,0.16)';

/** Soft shadow cast on the wall (below and to the right of the object), composited underneath. */
export function wallShadow(buf: PixelBuf, area: Rect): void {
  const { x, y, w, h } = area;
  for (let row = y + 1; row <= y + h; row++) buf.under(x + w, row, WALL_SHADOW);
  for (let col = x + 1; col <= x + w; col++) buf.under(col, y + h, WALL_SHADOW);
}
