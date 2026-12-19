import type { Rect } from '../furn-layer.util';
import type { ViewRect } from './frame.type';

/** Whether a world rectangle touches the visible part of the world. */
export function inView(view: ViewRect, rect: Rect): boolean {
  return rect.x < view.x1 && rect.x + rect.w > view.x0 && rect.y < view.y1 && rect.y + rect.h > view.y0;
}
