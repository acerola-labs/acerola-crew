// Shared constants of the building core: area ids, wall styles and the dimensions the core rooms are drawn with.
import type { WallStyle } from '../../../art/api.type';
import { COL_W, ROOM_H } from '../../constants.data';

/** Id of the reception area. */
export const RECEPTION_ID = 'core:recepcao';
/** Id of the restroom area. */
export const RESTROOM_ID = 'core:banheiros';
/** Id of the cafe area. */
export const CAFE_ID = 'core:copa';
/** Id of the lounge area (also used by the compact break room). */
export const LOUNGE_ID = 'core:lounge';

/** Core walls: light, cool and neutral tones, with a different finish for each environment. */
export const CORE_WALLS = {
  reception: { base: '#e9e5dc', trim: '#a88e6c', pattern: 'wood_panel' } satisfies WallStyle,
  restroom: { base: '#dce8ee', trim: '#8fb0c0', pattern: 'tiles' } satisfies WallStyle,
  cafe: { base: '#eef0ee', trim: '#9aa6ad', pattern: 'plain' } satisfies WallStyle,
  cafeSplash: { base: '#d9dcdf', trim: '#8d969e', pattern: 'marble' } satisfies WallStyle,
  lounge: { base: '#e6e2ea', trim: '#8f8aa3', pattern: 'plain' } satisfies WallStyle,
  glass: { base: '#cfe6f0', trim: '#9fb9c6', pattern: 'glass' } satisfies WallStyle,
};

/** Centers (in local tiles) of the two elevators on the north face of the reception. */
export const ELEVATOR_CX = [3, 6.5] as const;

/** Width of a core room in tiles (one building column). */
export const CORE_ROOM_W = COL_W;
/** Height of a core room in tiles. */
export const CORE_ROOM_H = ROOM_H;
/** Thickness of the side walls, in tiles: the wall faces start this far from the room edge. */
export const WALL_INSET = 0.5;
/** Width of the wall face between the two side walls. */
export const WALL_FACE_W = CORE_ROOM_W - 2 * WALL_INSET;
/** Local row of the south wall (the opening towards the corridor). */
export const SOUTH_WALL_ROW = CORE_ROOM_H - 1;
/** First local row of the floor in front of the north wall face. */
export const FLOOR_TOP_ROW = 2;
/** Local column where the walkable interior starts. */
export const INTERIOR_X = 1;
/** Width of the walkable interior in tiles. */
export const INTERIOR_W = CORE_ROOM_W - 2 * INTERIOR_X;
