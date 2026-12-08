// Paints the cached light map (multiplied over the scene): outside tone, corridor closures, each area's tone,
// the night ceiling light of lit rooms, and the halos.
import { TILE } from '../../art/api.type';
import { mixRgb, rgbCss, type Ambient } from './daylight.module';
import { areaColor, areaLight, areaRadiance, ceilingGlow } from './lighting-area.util';
import { HALO_NIGHT_FROM, paintHalos } from './lighting-halos.component';
import { vignetteSprite } from './lighting-sprites.component';
import type { LightScene } from './lighting-types.type';
import type { AreaVis } from './scene.component';

/** World pixels per light-map pixel. */
export const MAP_SCALE = 2;
/** Corridor tone: mostly the inside light, a little of the dim one. */
const CORRIDOR_DIM_MIX = 0.18;
/** Ceiling light weaker than this is not painted. */
const MIN_CEILING_GLOW = 0.05;
/** Cover below which an area is not painted at all. */
const MIN_COVER = 0.01;

/** Everything one light-map paint reads. */
export interface LightMapInput {
  ambient: Ambient;
  scene: LightScene;
  now: number;
  /** World position (px) of the map's top-left corner. */
  origin: { x: number; y: number };
  /** Map size in map pixels. */
  size: { width: number; height: number };
  /** Presence light level of the shared areas, by area id. */
  levels: ReadonlyMap<string, number>;
  /** Building columns (the width of the building). */
  columns: number;
}

/** Fills the map with the outside tone and switches to world coordinates. */
function startMap(map: CanvasRenderingContext2D, input: LightMapInput): void {
  const { ambient, origin, size } = input;
  map.setTransform(1, 0, 0, 1, 0, 0);
  map.globalCompositeOperation = 'source-over';
  map.globalAlpha = 1;
  map.fillStyle = rgbCss(ambient.outside);
  map.fillRect(0, 0, size.width, size.height);
  // from here on, world coordinates
  map.setTransform(1 / MAP_SCALE, 0, 0, 1 / MAP_SCALE, -origin.x / MAP_SCALE, -origin.y / MAP_SCALE);
}

/** Corridor closures in the empty slots (glass facade on the north, low wall on the south). */
function paintShellClosures(map: CanvasRenderingContext2D, scene: LightScene, tone: string): void {
  for (const shell of scene.shells) {
    if (scene.roomInSlot(shell.slot)) continue;
    const rect = shell.rect;
    map.fillStyle = tone;
    if (rect.y === 0) map.fillRect(rect.x * TILE, (rect.y + rect.h - 2) * TILE, rect.w * TILE, 2 * TILE);
    else map.fillRect(rect.x * TILE, rect.y * TILE, rect.w * TILE, TILE);
  }
}

/** At night, the center of lit rooms is brighter than the corners (ceiling light). */
function paintCeilingLight(map: CanvasRenderingContext2D, area: AreaVis, strength: number): void {
  if (strength <= MIN_CEILING_GLOW) return;
  const target = (area.room ? area.layout.shade : undefined) ?? area.px;
  map.globalCompositeOperation = 'multiply';
  map.globalAlpha = Math.min(1, strength);
  map.drawImage(vignetteSprite(), target.x, target.y, target.w, target.h);
  map.globalAlpha = 1;
  map.globalCompositeOperation = 'source-over';
}

/** Paints one area's tone and ceiling light; returns how much light it radiates, or null if not painted. */
function paintArea(map: CanvasRenderingContext2D, input: LightMapInput, area: AreaVis, corridorTone: string): number | null {
  const light = areaLight(area, input.now, input.levels);
  if (light.cover <= MIN_COVER) return null;
  const pixels = area.px;
  const shade = area.room ? area.layout.shade : undefined;
  const tone = rgbCss(areaColor(input.ambient, area, light));
  if (shade && light.cover >= 1) {
    // the low wall of the north rooms (outside the shadow) gets the corridor light
    map.fillStyle = corridorTone;
    map.fillRect(pixels.x, pixels.y, pixels.w, pixels.h);
    map.fillStyle = tone;
    map.fillRect(shade.x, shade.y, shade.w, shade.h);
  } else {
    map.fillStyle = tone;
    map.fillRect(pixels.x, pixels.y, pixels.w, pixels.h);
  }
  paintCeilingLight(map, area, ceilingGlow(area, light, input.ambient.night));
  return areaRadiance(area, light);
}

/** Paints every area and collects how much light each radiates. */
function paintAreas(map: CanvasRenderingContext2D, input: LightMapInput, corridorTone: string): Map<AreaVis, number> {
  const radiance = new Map<AreaVis, number>();
  for (const area of input.scene.areas.values()) {
    const value = paintArea(map, input, area, corridorTone);
    if (value !== null) radiance.set(area, value);
  }
  return radiance;
}

/** Repaints the whole light map. */
export function paintLightMap(map: CanvasRenderingContext2D, input: LightMapInput): void {
  const { ambient, scene } = input;
  startMap(map, input);
  const corridorTone = rgbCss(mixRgb(ambient.inside, ambient.dim, CORRIDOR_DIM_MIX));
  paintShellClosures(map, scene, corridorTone);
  const radiance = paintAreas(map, input, corridorTone);
  if (ambient.night < HALO_NIGHT_FROM) {
    map.setTransform(1, 0, 0, 1, 0, 0);
    return;
  }
  paintHalos(map, { scene, radiance, night: ambient.night, columns: input.columns });
}
