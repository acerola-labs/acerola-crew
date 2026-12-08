// The lounge: TV with sofa set, ping-pong table with spectators, arcades, bookshelves and beanbags.
import { COL_W, SOUTH_Y } from '../constants.data';
import { AreaBuilder, SEATED_SORT_BIAS } from './builder.module';
import {
  CORE_ROOM_H,
  CORE_ROOM_W,
  CORE_WALLS,
  FLOOR_TOP_ROW,
  INTERIOR_W,
  INTERIOR_X,
  LOUNGE_ID,
  SOUTH_WALL_ROW,
  WALL_FACE_W,
  WALL_INSET,
} from './core.data';
import { addBeanbags, addSideCaps, addSofaSet } from './core-shell.util';
import type { AreaLayout } from './types.type';

const FLOOR_SEED = 401;
/** Local column and width of the wide passage in the middle of the north face. */
const PASSAGE_X = 7;
const PASSAGE_W = 3;

/** Floor, rugs, walls (TV wall to the west, glass to the east, wide passage), walkable area and door. */
function addShell(builder: AreaBuilder): void {
  const wall = CORE_WALLS.lounge;
  builder.floor('wood', { lx: 0, ly: 0, w: CORE_ROOM_W, h: CORE_ROOM_H }, FLOOR_SEED);
  builder.rug({ lx: 1.5, ly: 3.2, w: 7, h: 5.2 }, '#4f8a5b', 402);
  builder.rug({ lx: 9.2, ly: 4.6, w: 5.6, h: 4.4 }, '#d7c8a8', 403);
  builder.face({ lx: WALL_INSET, w: 6.5 }, wall);
  builder.face({ lx: 10, w: 5.5 }, CORE_WALLS.glass);
  builder.south({ lx: WALL_INSET, w: WALL_FACE_W, ly: SOUTH_WALL_ROW }, { ...wall, exterior: true });
  addSideCaps(builder, wall);
  builder.walk(INTERIOR_X, FLOOR_TOP_ROW, INTERIOR_W, CORE_ROOM_H - FLOOR_TOP_ROW - 1);
  builder.walk(PASSAGE_X, 0, PASSAGE_W, 2);
  builder.area.door = { x: COL_W + PASSAGE_X, y: SOUTH_Y, w: PASSAGE_W, h: 2 };
}

/** TV and painting on the wall, sofa set facing the TV. */
function addTelevisionCorner(builder: AreaBuilder): void {
  builder.wall('tv', 4.5, undefined, { order: 0.4 });
  builder.wall('painting', 1.75, undefined, { order: 0.5 });
  addSofaSet(builder, 3);
}

/** Ping-pong table (players at the west and east ends). */
function addPingPong(builder: AreaBuilder): void {
  builder.furn('pingpong_table', 10, 6, { order: 0.4 });
  const playerY = builder.py(7) + 5;
  const sortY = builder.py(8) + SEATED_SORT_BIAS;
  builder.spot('pingpong', 9, 7, { dir: 'right', x: builder.px(10) - 8, y: playerY, group: 'pingpong', sortY });
  builder.spot('pingpong', 13, 7, { dir: 'left', x: builder.px(13) + 8, y: playerY, group: 'pingpong', sortY });
}

/** Arcades, bookshelves and the plants and appliances around the room. */
function addGamesAndShelves(builder: AreaBuilder): void {
  for (const column of [13, 14]) {
    builder.furn('arcade', column, 2, { order: 0.3 });
    builder.spot('arcade', column, 3, { dir: 'up', dy: -3 });
  }
  builder.furn('bookshelf', 10, 2, { order: 0.3 });
  builder.spot('shelf', 10, 3, { dir: 'up', dx: 8, dy: -2 });
  builder.furn('binder_shelf', 12, 2, { order: 0.31 });
  // A low plant under the painting (a tall one would cover it).
  builder.furn('plant_small', 1, 2, { variant: 'fern', order: 0.2 });
  builder.furn('plant_tall', 6, 2, { variant: 'palm', order: 0.21 });
  builder.furn('printer', 1, 10, { order: 0.3 });
  builder.furn('floor_lamp', 1, 7, { order: 0.32 });
  builder.furn('plant_tall', 14, 10, { variant: 'monstera', order: 0.22 });
}

/** Builds the lounge area (second column, south side of the corridor). */
export function layoutLounge(): AreaLayout {
  const builder = new AreaBuilder(LOUNGE_ID, 'lounge', { x: COL_W, y: SOUTH_Y, w: CORE_ROOM_W, h: CORE_ROOM_H });
  addShell(builder);
  addTelevisionCorner(builder);
  addPingPong(builder);
  addGamesAndShelves(builder);
  addBeanbags(builder, 6);
  builder.spot('talk', 11, 9, { dir: 'right', group: 'talk:lounge', dx: -1 });
  builder.spot('talk', 12, 9, { dir: 'left', group: 'talk:lounge', dx: 1 });
  // Ping-pong spectators: behind the table, facing the camera.
  builder.spot('watch', 10, 5, { dir: 'down', group: 'watch:pingpong', dx: 2 });
  builder.spot('watch', 12, 5, { dir: 'down', group: 'watch:pingpong', dx: -2 });
  return builder.build();
}
