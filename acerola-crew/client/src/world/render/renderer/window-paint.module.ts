import type { Rect } from '../furn-layer.util';
import { opaqueBounds, wallItemOrigin, wallSprites, type WallVis } from '../scene/scene.component';
import { drawSeasonalWindow } from '../seasonal/seasonal.component';
import type { FrameState } from './frame.type';
import { safeDraw } from './safe-draw.util';
import type { WorldServices } from './world-services.type';

/** The glass is this many px inside the opaque bounds of a window sprite that does not say where its glass is. */
const GLASS_INSET = 2;

/** How a window is to be drawn: opacity (1 = fully visible) and how far it is lowered by the rising walls. */
export interface WindowRequest {
  wall: WallVis;
  alpha: number;
  rise: number;
}

/** The glass rectangle of a window sprite: the one the art marks, or the opaque area minus a small inset. */
function glassOf(sprite: { canvas: HTMLCanvasElement; rects?: { glass?: Rect } }): Rect {
  const marked = sprite.rects?.glass;
  if (marked) return marked;
  const bounds = opaqueBounds(sprite.canvas);
  return { x: bounds.x + GLASS_INSET, y: bounds.y + GLASS_INSET, w: bounds.w - 2 * GLASS_INSET, h: bounds.h - 2 * GLASS_INSET };
}

/** A window: the sky and the view behind the glass, the seasonal decoration, then the frame on top. */
export function drawWindow(services: WorldServices, frame: FrameState, request: WindowRequest): void {
  const { wall, alpha, rise } = request;
  const { ctx } = frame;
  const sprites = wallSprites(services.art, 'window', wall.variant, 0, wall.seed);
  if (!sprites) return;
  const origin = wallItemOrigin(wall, sprites.base);
  const glass = glassOf(sprites.base);
  const view = { x: origin.x + glass.x, y: origin.y + rise + glass.y, w: glass.w, h: glass.h };
  ctx.globalAlpha *= alpha;
  safeDraw(() => services.art.drawWindowView(ctx, view, frame.hour, frame.now, wall.seed));
  drawSeasonalWindow(ctx, frame.theme, view, frame.now, wall.seed);
  ctx.drawImage(sprites.base.canvas, origin.x, origin.y + rise);
}
