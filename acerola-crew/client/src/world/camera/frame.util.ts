// Pure framing rules of the world camera: how the overview fits the building and what pixel density the scene is drawn at.
import { TILE } from '../constants.data';

/** A rectangle in world px. */
export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Margins (CSS px) of the overview: floating pills above the rooms, the curb below, the sides. */
export const OVERVIEW_MARGIN = { top: 34, bottom: 10, side: 16 } as const;

/** How far above the north wall the overview starts (tall signs and wall items), in tiles. */
const OVERVIEW_NORTH_TILES = 1.5;
/** Half-tile of slack on the west and east sides of the overview. */
const OVERVIEW_SIDE_SLACK = TILE / 2;
/** Extra height of the overview below the building (hedge and sidewalk) plus the north part, in tiles. */
const OVERVIEW_EXTRA_HEIGHT_TILES = 3.5;
/** The smallest free area (CSS px) the overview fits into, so tiny or fully covered views still get a zoom. */
const MIN_FREE_SIDE = 80;
/** Highest pixel density the scene is drawn at. */
const MAX_DPR = 3;
/** Pixels of screen per world pixel the power-save mode aims for. */
const POWER_SAVE_TARGET_SCALE = 0.7;

/** Insets (CSS px) covered by the UI panels around the canvas. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Overview framing: the building from 1.5 tiles above the north wall (signs and tall items) down to the south curb (hedge and
 * sidewalk), inside the free area (outside the UI panels). Returns the zoom that fits, the world point to center and how much
 * (CSS px) that point sits below the center of the free area (the top and bottom margins differ). Pure.
 */
export function overviewFrame(
  building: Bounds,
  viewW: number,
  viewH: number,
  insets: Insets,
): { zoom: number; cx: number; cy: number; dy: number } {
  const margin = OVERVIEW_MARGIN;
  const frame = {
    x: building.x - OVERVIEW_SIDE_SLACK,
    y: building.y - OVERVIEW_NORTH_TILES * TILE,
    w: building.w + TILE,
    h: building.h + OVERVIEW_EXTRA_HEIGHT_TILES * TILE,
  };
  const freeW = Math.max(MIN_FREE_SIDE, viewW - insets.left - insets.right - 2 * margin.side);
  const freeH = Math.max(MIN_FREE_SIDE, viewH - insets.top - insets.bottom - margin.top - margin.bottom);
  return {
    zoom: Math.min(freeW / frame.w, freeH / frame.h),
    cx: frame.x + frame.w / 2,
    cy: frame.y + frame.h / 2,
    dy: (margin.top - margin.bottom) / 2,
  };
}

/**
 * Density the scene is drawn at: the screen's (from 1 to 3) or, in power save, the smallest that still gives about 0.7 pixel per
 * world pixel (1 with zoom >= 0.7; 2 on the phone overview, otherwise the pixel art turns blurry), never above the screen's. The
 * world is enlarged without smoothing on the screen canvas; the texts stay at the screen's density.
 */
export function renderDpr(deviceDpr: number | undefined, powerSave: boolean, zoom = 1): number {
  const deviceDensity = Math.max(1, Math.min(MAX_DPR, deviceDpr || 1));
  if (!powerSave) return deviceDensity;
  return Math.min(deviceDensity, Math.max(1, Math.ceil(POWER_SAVE_TARGET_SCALE / Math.max(zoom, 1e-3) - 1e-6)));
}
