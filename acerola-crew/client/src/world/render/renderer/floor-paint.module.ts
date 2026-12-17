import { TILE } from '../../../art/api.type';
import { sweepDelay, type BuildAnim } from '../anim.module';
import type { AreaVis } from '../scene/scene.component';

/** The sweep runs a little past 1 so the last tiles are in by the time the floor is done. */
const SWEEP_OVERSHOOT = 1.06;

/** The floor of an area: whole when finished, tile by tile on a diagonal sweep while it builds or dismantles. */
export function drawFloor(ctx: CanvasRenderingContext2D, request: { area: AreaVis; anim: BuildAnim }): void {
  const { area, anim } = request;
  const origin = area.px;
  if (anim.floor >= 1) {
    ctx.drawImage(area.floor, origin.x, origin.y);
    return;
  }
  if (anim.floor <= 0) return;
  // sweep: tiles appear diagonally (and vanish in reverse order when dismantling)
  const w = area.layout.rect.w;
  const h = area.layout.rect.h;
  const reach = anim.floor * SWEEP_OVERSHOOT;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (sweepDelay(i, j, w, h) > reach) continue;
      ctx.drawImage(area.floor, i * TILE, j * TILE, TILE, TILE, origin.x + i * TILE, origin.y + j * TILE, TILE, TILE);
    }
  }
}
