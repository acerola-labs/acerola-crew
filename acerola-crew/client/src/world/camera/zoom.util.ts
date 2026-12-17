// Pure zoom-level rules of the world camera: the "sharp" levels (zoom x dpr is a whole number of device pixels) and snapping.
import { ZOOM_MAX, ZOOM_MIN } from '../constants.data';

/** Which neighbour of a zoom value snapping picks. */
export type SnapDirection = 'nearest' | 'down' | 'up';

const EPSILON = 1e-6;
/** Levels are rounded to this many parts per unit to avoid float noise (1/3 and so on). */
const LEVEL_PRECISION = 1000;
/** From this zoom on, half-integer levels are also sharp enough (the 1px irregularity is imperceptible). */
const HALF_LEVEL_FROM = 2;

/** Sharp zoom levels: zoom x dpr whole (and half-whole above 2x on dpr 1), from the lowest allowed zoom up to the maximum. */
export function zoomLevels(dpr: number, minZoom: number): number[] {
  const min = Math.min(minZoom, ZOOM_MIN);
  const set = new Set<number>();
  // whole device pixels (perfect sharpness)
  for (let k = 1; k <= ZOOM_MAX * dpr; k++) set.add(Math.round((k / dpr) * LEVEL_PRECISION) / LEVEL_PRECISION);
  // half levels from 2x on
  for (let half = HALF_LEVEL_FROM * 2; half <= ZOOM_MAX * 2; half++) set.add(half / 2);
  const levels = [...set].filter((level) => level >= min - EPSILON && level <= ZOOM_MAX + EPSILON).sort((low, high) => low - high);
  if (!levels.length || levels[0] > min + EPSILON) levels.unshift(min);
  return levels;
}

/** Index of the level closest to a zoom (the first one wins a tie). */
export function nearestLevelIndex(levels: readonly number[], zoom: number): number {
  let best = 0;
  for (let k = 0; k < levels.length; k++) if (Math.abs(levels[k] - zoom) < Math.abs(levels[best] - zoom)) best = k;
  return best;
}

/** How each direction picks a level: the highest not above, the lowest not below, or the closest. */
const SNAPPERS: Record<SnapDirection, (levels: readonly number[], zoom: number) => number> = {
  down: (levels, zoom) => {
    let best = levels[0];
    for (const level of levels) if (level <= zoom + EPSILON) best = level;
    return best;
  },
  up: (levels, zoom) => levels.find((level) => level >= zoom - EPSILON) ?? levels[levels.length - 1],
  nearest: (levels, zoom) => levels[nearestLevelIndex(levels, zoom)],
};

/** The sharp level a zoom snaps to in the given direction. */
export function snapToLevel(levels: readonly number[], zoom: number, direction: SnapDirection): number {
  return SNAPPERS[direction](levels, zoom);
}

/** The level `steps` positions above (or below, when negative) the one closest to a zoom, clamped to the ends. */
export function stepLevel(levels: readonly number[], zoom: number, steps: number): number {
  const index = nearestLevelIndex(levels, zoom);
  return levels[Math.max(0, Math.min(levels.length - 1, index + steps))];
}
