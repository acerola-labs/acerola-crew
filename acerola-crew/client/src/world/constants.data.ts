// World dimensions and rhythms. Everything in tiles (TILE px) unless stated otherwise.
import { TILE } from '../art/api.type';
import type { CoreLayout } from './api.module';

export { TILE };

/** Width of a building column (one room to the north + one to the south). */
export const COL_W = 16;
/** Height of a room: 2 rows of north wall face + 9 of floor + 1 of south wall. */
export const ROOM_H = 12;
/** Height of the corridor that crosses the building from east to west. */
export const CORRIDOR_H = 5;
let coreLayout: CoreLayout = 'full';

/** Chosen at boot, before building the office (switching reloads the page: rooms change column). */
export function setCoreLayout(layout: CoreLayout): void {
  coreLayout = layout;
}

/** The core layout chosen at boot. */
export function getCoreLayout(): CoreLayout {
  return coreLayout;
}

/** Core columns: reception/restrooms and pantry/lounge, or only reception/lounge in the compact layout. */
export function coreCols(): number {
  return coreLayout === 'compact' ? 1 : 2;
}

/** Top row (tile y) of the north rooms. */
export const NORTH_Y = 0;
/** Top row (tile y) of the corridor. */
export const CORRIDOR_Y = ROOM_H;
/** Top row (tile y) of the south rooms. */
export const SOUTH_Y = ROOM_H + CORRIDOR_H;
/** Total height of the building in tiles. */
export const BUILDING_H = ROOM_H * 2 + CORRIDOR_H;

/** First (local) column of the rooms' 2-tile door. */
export const DOOR_X = 7;
/** Width of the room door in tiles. */
export const DOOR_W = 2;

/** Outdoor margin west of the building (tiles). */
export const EXT_WEST = 56;
/** Outdoor margin east of the building (tiles). */
export const EXT_EAST = 56;
/** Outdoor margin north of the building (tiles). */
export const EXT_NORTH = 40;
/** Outdoor margin south of the building (tiles). */
export const EXT_SOUTH = 44;

/** Walking speed in world px per second. */
export const WALK_SPEED = 3.2 * TILE;
/** Running speed in world px per second. */
export const RUN_SPEED = 6 * TILE;

/** Horizontal offset of the feet inside the tile the character stands on. */
export const FOOT_DX = TILE / 2;
/** Vertical offset of the feet inside the tile the character stands on. */
export const FOOT_DY = 11;

/** Allowed zoom range (CSS pixels per world pixel): minimum. */
export const ZOOM_MIN = 1;
/** Allowed zoom range (CSS pixels per world pixel): maximum. */
export const ZOOM_MAX = 6;

/** Duration of the room assembly animation (ms). */
export const BUILD_MS = 2600;
/** Duration of the room dismantling animation (ms). */
export const DISMANTLE_MS = 2200;
/** Wait (ms) before an unlisted room starts dismantling. */
export const DISMANTLE_DELAY_MS = 1500;
/** A free slot before the last room waits this long before the farthest room moves into it. */
export const COMPACT_DELAY_MS = 1200;
/** Debounce (ms) for agents that vanish from the snapshot. */
export const MISSING_DEBOUNCE_MS = 3000;
