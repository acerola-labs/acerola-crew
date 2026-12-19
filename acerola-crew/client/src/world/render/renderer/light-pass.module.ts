import { TILE } from '../../../art/api.type';
import { BUILDING_H, COL_W } from '../../constants.data';
import { areaBuildAnim } from './area/anim.util';
import { inView } from './view.util';
import type { AreaVis } from '../scene/scene.component';
import { drawSeasonalAmbient, drawSeasonalLights } from '../seasonal/seasonal.component';
import type { FrameState } from './frame.type';

/** How dark a room with the light off gets (0..1), while building and when finished; the night adds a little more. */
const DARKNESS = { building: 0.5, finished: 0.74, nightBoost: 0.1 } as const;
/** Darkness below this is not worth a rectangle. */
const MIN_DARKNESS = 0.01;
/** Colour of the shade over a room whose light is off. */
const SHADE_RGB = '8,12,36';

/** Whether a room is being built or taken apart. */
function isChanging(phase: string): boolean {
  return phase === 'building' || phase === 'dismantling';
}

/** Shade over the rooms whose light is off (and the fade while the light turns on or off). */
export function drawDarkRooms(frame: FrameState, request: { areas: ReadonlyMap<string, AreaVis>; night: number }): void {
  const { ctx, now } = frame;
  for (const area of request.areas.values()) {
    const room = area.room;
    if (!room || !area.layout.shade) continue;
    const light = room.light(now);
    const strength = (room.phase === 'building' ? DARKNESS.building : DARKNESS.finished) + DARKNESS.nightBoost * request.night;
    // while building or dismantling the darkness follows the visible floor (the courtyard does not darken)
    const cover = isChanging(room.phase) ? areaBuildAnim(area, now).floor : 1;
    const dark = (1 - light) * strength * cover;
    if (dark <= MIN_DARKNESS) continue;
    const shade = area.layout.shade;
    ctx.fillStyle = `rgba(${SHADE_RGB},${dark})`;
    ctx.fillRect(shade.x, shade.y, shade.w, shade.h);
  }
}

/** The lights of the season (string lights, candles) in the finished rooms the view shows. */
export function drawSeasonalRoomLights(frame: FrameState, areas: ReadonlyMap<string, AreaVis>): void {
  if (frame.theme === 'none') return;
  for (const area of areas.values()) {
    if (area.room && area.room.phase !== 'ready') continue;
    if (!inView(frame.view, area.px)) continue;
    drawSeasonalLights(frame.ctx, frame.theme, area.layout, area.room ? area.room.light(frame.now) : 1);
  }
}

/** The weather of the season (snow, fireflies) over the darkness, only outside the building. */
export function drawSeasonalWeather(frame: FrameState, cols: number): void {
  const building = { x: 0, y: 0, w: cols * COL_W * TILE, h: BUILDING_H * TILE };
  const { view } = frame;
  drawSeasonalAmbient(
    frame.ctx,
    frame.theme,
    { x: view.x0, y: view.y0, w: view.x1 - view.x0, h: view.y1 - view.y0, scale: frame.scale },
    building,
    frame.now,
  );
}
