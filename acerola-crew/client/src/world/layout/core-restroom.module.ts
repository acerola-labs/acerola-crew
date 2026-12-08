// The restrooms: sinks with mirrors along the north wall, stalls, a bench and plants. Entered from the south door.
import { SOUTH_Y } from '../constants.data';
import { AreaBuilder } from './builder.module';
import {
  CORE_ROOM_H,
  CORE_ROOM_W,
  CORE_WALLS,
  FLOOR_TOP_ROW,
  INTERIOR_W,
  INTERIOR_X,
  RESTROOM_ID,
  SOUTH_WALL_ROW,
  WALL_FACE_W,
  WALL_INSET,
} from './core.data';
import { addBench, addSideCaps } from './core-shell.util';
import type { AreaLayout } from './types.type';

const FLOOR_SEED = 201;
const SINK_COUNT = 3;
const STALL_COUNT = 3;
/** Local column and width of the door opening in the north face. */
const DOOR_X = 7;
const DOOR_W = 2;

/** Floor, rug, walls (with the door opening), walkable area and door. */
function addShell(builder: AreaBuilder): void {
  const wall = CORE_WALLS.restroom;
  builder.floor('tile_white', { lx: 0, ly: 0, w: CORE_ROOM_W, h: CORE_ROOM_H }, FLOOR_SEED);
  // A small rug only in front of the sinks (no big rug in the middle of a restroom).
  builder.rug({ lx: 2, ly: 3.15, w: 3, h: 0.85 }, '#6fa3b8', 202);
  builder.face({ lx: WALL_INSET, w: WALL_FACE_W }, wall, [{ lx: DOOR_X, w: DOOR_W }]);
  builder.wall('door_frame', 8, undefined, { order: 0.05 });
  builder.south({ lx: WALL_INSET, w: WALL_FACE_W, ly: SOUTH_WALL_ROW }, { ...wall, exterior: true });
  addSideCaps(builder, wall);
  builder.walk(INTERIOR_X, FLOOR_TOP_ROW, INTERIOR_W, CORE_ROOM_H - FLOOR_TOP_ROW - 1);
  builder.walk(DOOR_X, 0, DOOR_W, 2);
  builder.area.door = { x: DOOR_X, y: SOUTH_Y, w: DOOR_W, h: 2 };
}

/** Sinks with mirrors, plus the bin, a plant and the clock beside them. */
function addSinks(builder: AreaBuilder): void {
  for (let i = 0; i < SINK_COUNT; i++) {
    builder.wall('mirror', 2.5 + i, undefined, { order: 0.3 });
    builder.furn('sink', 2 + i, 2, { order: 0.35 });
    builder.spot('sink', 2 + i, 3, { dir: 'up', dy: -3 });
  }
  builder.furn('trash_bin', 5, 2, { order: 0.4 });
  builder.furn('plant_small', 1, 2, { variant: 'fern', order: 0.2 });
  builder.wall('clock', 6, undefined, { order: 0.5 });
}

/** Stalls against the north wall (people enter through the south door and disappear). */
function addStalls(builder: AreaBuilder): void {
  for (let i = 0; i < STALL_COUNT; i++) {
    const column = 9 + i * 2;
    const stall = builder.furn('toilet_stall', column, 2, { order: 0.3 + i * 0.05 });
    builder.spot('stall', column, 4, {
      dir: 'up',
      furnitureId: stall,
      x: builder.px(column + 1),
      y: builder.py(4) - 3,
      sortY: builder.py(4) - 0.5,
    });
  }
}

/** Poster, plants, waiting bench and the last rug and bins. */
function addDecoration(builder: AreaBuilder): void {
  builder.wall('poster', 1.5, 'cat', { order: 0.5 });
  builder.furn('plant_small', 14, 6, { variant: 'succulent', order: 0.2 });
  builder.furn('plant_tall', 1, 10, { variant: 'ficus', order: 0.21 });
  builder.furn('plant_tall', 14, 10, { variant: 'monstera', order: 0.22 });
  addBench(builder, 3, 9);
  builder.furn('trash_bin', 9, 10, { order: 0.6 });
  builder.rug({ lx: 2.5, ly: 9.9, w: 3, h: 0.9 }, '#9cc3cf', 203);
  builder.furn('plant_small', 1, 6, { variant: 'flower', order: 0.24 });
  builder.furn('plant_small', 12, 10, { variant: 'fern', order: 0.25 });
}

/** Builds the restroom area (west column, south side of the corridor). */
export function layoutRestroom(): AreaLayout {
  const builder = new AreaBuilder(RESTROOM_ID, 'restroom', { x: 0, y: SOUTH_Y, w: CORE_ROOM_W, h: CORE_ROOM_H });
  addShell(builder);
  addSinks(builder);
  addStalls(builder);
  addDecoration(builder);
  return builder.build();
}
