// The reception: elevators on the north wall, a front desk, a waiting corner with armchairs and a bench.
import { NORTH_Y } from '../constants.data';
import { AreaBuilder } from './builder.module';
import {
  CORE_ROOM_H,
  CORE_ROOM_W,
  CORE_WALLS,
  ELEVATOR_CX,
  FLOOR_TOP_ROW,
  INTERIOR_W,
  INTERIOR_X,
  RECEPTION_ID,
  WALL_FACE_W,
  WALL_INSET,
} from './core.data';
import { addBench, addGlassPartitions, addSideCaps } from './core-shell.util';
import type { AreaLayout } from './types.type';

const FLOOR_SEED = 101;
/** Local columns of the glass partitions at the two ends of the open south side. */
const GLASS_COLUMNS = [1, 2, 3, 12, 13, 14];

/** Floor, rugs, north wall face and side walls. */
function addShell(builder: AreaBuilder): void {
  const wall = CORE_WALLS.reception;
  builder.floor('marble', { lx: 0, ly: 0, w: CORE_ROOM_W, h: CORE_ROOM_H }, FLOOR_SEED);
  builder.rug({ lx: 1.5, ly: 2.2, w: 6.5, h: 2.6 }, '#3d5a80', 102);
  builder.rug({ lx: 8.6, ly: 6.4, w: 5.2, h: 3.2 }, '#b65f3a', 103);
  builder.face({ lx: WALL_INSET, w: WALL_FACE_W }, wall);
  addSideCaps(builder, wall);
}

/** The elevators (where everyone arrives and leaves) and the wall decoration. */
function addElevatorsAndWallItems(builder: AreaBuilder): void {
  ELEVATOR_CX.forEach((centerX, i) => {
    builder.wall('elevator', centerX, undefined, { order: 0.2 + i * 0.1 });
    const column = Math.floor(centerX - 0.5);
    builder.spot('elevator', column, 2, { dir: 'up', x: builder.px(centerX), y: builder.py(2) + 2, group: `elevator:${i}` });
  });
  builder.wall('sign', 11, undefined, { order: 0.9 });
  builder.wall('clock', 8.15, undefined, { order: 0.7 });
  builder.wall('painting', 14.25, undefined, { order: 0.6 });
}

/** The front desk with the plants and the cabinet around it. */
function addFrontDesk(builder: AreaBuilder): void {
  builder.furn('plant_tall', 1, 2, { variant: 'monstera', order: 0.2 });
  builder.furn('plant_tall', 14, 4, { variant: 'ficus', order: 0.21 });
  builder.furn('reception_desk', 9, 5, { order: 0.4 });
  builder.furn('plant_small', 12, 5, { variant: 'flower', order: 0.45 });
  builder.furn('filing_cabinet', 8, 5, { order: 0.42 });
}

/** Waiting corner with two armchairs around a coffee table. */
function addArmchairCorner(builder: AreaBuilder): void {
  builder.seat('armchair', 9, 8, { furniture: 'armchair', dir: 'right', variant: 'right', order: 0.6 });
  builder.furn('coffee_table', 10, 8, { order: 0.58 });
  builder.seat('armchair', 12, 8, { furniture: 'armchair', dir: 'left', variant: 'left', order: 0.61 });
  builder.furn('plant_tall', 14, 9, { variant: 'palm', order: 0.22 });
}

/** Waiting bench (looking down) with a water cooler and a fern. */
function addBenchCorner(builder: AreaBuilder): void {
  addBench(builder, 2, 7);
  builder.furn('plant_small', 4, 7, { variant: 'fern', order: 0.52 });
  builder.furn('water_cooler', 1, 7, { order: 0.53 });
  builder.spot('water', 1, 8, { dir: 'up', dy: -3 });
}

/** Builds the reception area. */
export function layoutReception(): AreaLayout {
  const builder = new AreaBuilder(RECEPTION_ID, 'reception', { x: 0, y: NORTH_Y, w: CORE_ROOM_W, h: CORE_ROOM_H });
  addShell(builder);
  addElevatorsAndWallItems(builder);
  addFrontDesk(builder);
  addArmchairCorner(builder);
  addBenchCorner(builder);
  // Open to the corridor: glass partitions at the ends.
  addGlassPartitions(builder, GLASS_COLUMNS);
  builder.walk(INTERIOR_X, FLOOR_TOP_ROW, INTERIOR_W, CORE_ROOM_H - FLOOR_TOP_ROW);
  builder.spot('talk', 6, 9, { dir: 'right', group: 'talk:recepcao', dx: -1 });
  builder.spot('talk', 7, 9, { dir: 'left', group: 'talk:recepcao', dx: 1 });
  const area = builder.build();
  area.shade = undefined;
  return area;
}
