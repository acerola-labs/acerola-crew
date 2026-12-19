// How lit an area is and which multiply color it gets on the light map (pure).
import { buildAnim } from '../anim.module';
import { mixRgb, WHITE, type Ambient, type Rgb } from '../daylight.module';
import type { AreaVis } from '../scene/scene.component';

/** Light (0..1) and cover (assembly/dismantling) of an area. */
export interface AreaLight {
  lit: number;
  cover: number;
}

/** Corridor tone: mostly the inside light, a little of the dim one. */
const CORRIDOR_DIM_MIX = 0.18;

/** Cafe, lounge and restrooms: light by presence. Reception and corridor stay always lit. */
export function presenceLit(area: AreaVis): boolean {
  const kind = area.layout.kind;
  return kind === 'cafe' || kind === 'lounge' || kind === 'restroom';
}

/** Light of an area, given the smoothed presence level of the shared areas. */
export function areaLight(area: AreaVis, now: number, coreLevel: ReadonlyMap<string, number>): AreaLight {
  const room = area.room;
  if (room) {
    const cover = room.phase === 'building' || room.phase === 'dismantling' ? buildAnim(room.phase, room.progress(now)).floor : 1;
    return { lit: room.light(now), cover };
  }
  if (presenceLit(area)) return { lit: coreLevel.get(area.id) ?? 0, cover: 1 };
  return { lit: 1, cover: 1 };
}

/** Multiply color of an area on the map. */
export function areaColor(ambient: Ambient, area: AreaVis, light: AreaLight): Rgb {
  let color: Rgb;
  if (area.room) {
    // an unlit room stays neutral on the map: its darkening is the room shadow (renderer)
    color = mixRgb(WHITE, ambient.inside, light.lit);
  } else if (area.layout.kind === 'corridor') {
    color = mixRgb(ambient.inside, ambient.dim, CORRIDOR_DIM_MIX);
  } else {
    color = mixRgb(ambient.dim, ambient.inside, light.lit);
  }
  return light.cover >= 1 ? color : mixRgb(ambient.outside, color, light.cover);
}

/** How much light an area radiates (windows): rooms by their light, empty shared areas in the dim. */
export function areaRadiance(area: AreaVis, light: AreaLight): number {
  if (area.room) return light.lit * light.cover;
  return presenceLit(area) ? 0.4 + 0.6 * light.lit : 1;
}

/** Strength of the night ceiling light (vignette) over an area. */
export function ceilingGlow(area: AreaVis, light: AreaLight, night: number): number {
  let base = 1;
  if (area.room || presenceLit(area)) base = light.lit;
  else if (area.layout.kind === 'corridor') base = 0;
  return base * light.cover * night;
}
