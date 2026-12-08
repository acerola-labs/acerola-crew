// The compact core's break room: a lounge with a kitchenette in place of the restrooms (same id as the lounge, so the TV and the chat circles keep working).
import { SOUTH_Y } from '../constants.data';
import { AreaBuilder } from './builder.module';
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
import { addBeanbags, addBistroTable, addSideCaps, addSofaSet } from './core-shell.util';
import type { AreaLayout } from './types.type';

const FLOOR_SEED = 401;
/** Local column and width of the passage in the middle of the north face. */
const PASSAGE_X = 7;
const PASSAGE_W = 3;
/** Rows of the two bistro tables. */
const BISTRO_ROWS = [6, 9];

/** Floor, rugs, walls (marble kitchenette to the west, TV wall to the east), walkable area and door. */
function addShell(builder: AreaBuilder): void {
  const wall = CORE_WALLS.lounge;
  builder.floor('wood', { lx: 0, ly: 0, w: CORE_ROOM_W, h: CORE_ROOM_H }, FLOOR_SEED);
  builder.rug({ lx: 1.6, ly: 5.3, w: 3.8, h: 4.6 }, '#b98a5e', 402);
  builder.rug({ lx: 9.5, ly: 3.2, w: 6, h: 5.2 }, '#4f8a5b', 403);
  builder.face({ lx: WALL_INSET, w: 6.5 }, CORE_WALLS.cafeSplash);
  builder.face({ lx: 10, w: 5.5 }, wall);
  builder.south({ lx: WALL_INSET, w: WALL_FACE_W, ly: SOUTH_WALL_ROW }, { ...wall, exterior: true });
  addSideCaps(builder, wall);
  builder.walk(INTERIOR_X, FLOOR_TOP_ROW, INTERIOR_W, CORE_ROOM_H - FLOOR_TOP_ROW - 1);
  builder.walk(PASSAGE_X, 0, PASSAGE_W, 2);
  builder.area.door = { x: PASSAGE_X, y: SOUTH_Y, w: PASSAGE_W, h: 2 };
}

/** The kitchenette against the north wall: fridge, sink, coffee machines, vending machine and water cooler. */
function addKitchenette(builder: AreaBuilder): void {
  builder.furn('fridge', 1, 2, { order: 0.2 });
  builder.spot('fridge', 1, 3, { dir: 'up', dy: -3 });
  builder.furn('counter_sink', 2, 2, { order: 0.22 });
  builder.spot('sink', 2, 3, { dir: 'up', dy: -3 });
  for (const column of [3, 4]) {
    const machine = builder.furn('coffee_machine', column, 2, { order: 0.24 });
    builder.spot('coffee', column, 3, { dir: 'up', dy: -3, furnitureId: machine });
  }
  builder.wall('poster', 3.5, 'coffee', { order: 0.45 });
  const vending = builder.furn('vending_machine', 5, 2, { order: 0.26 });
  builder.spot('snack', 5, 3, { dir: 'up', dy: -3, furnitureId: vending });
  builder.furn('water_cooler', 6, 2, { order: 0.28 });
  builder.spot('water', 6, 3, { dir: 'up', dy: -3 });
}

/** Sofa set facing the TV, then the beanbags and the conversation spots. */
function addLivingArea(builder: AreaBuilder): void {
  BISTRO_ROWS.forEach((row, i) => addBistroTable(builder, 3, row, i));
  builder.wall('tv', 12.5, undefined, { order: 0.4 });
  addSofaSet(builder, 11);
  addBeanbags(builder, 10);
  builder.spot('talk', 7, 8, { dir: 'right', group: 'talk:lounge', dx: -1 });
  builder.spot('talk', 8, 8, { dir: 'left', group: 'talk:lounge', dx: 1 });
}

/** Plants, lamp and bin in the free spots. */
function addFiller(builder: AreaBuilder): void {
  builder.furn('plant_small', 14, 2, { variant: 'fern', order: 0.2 });
  builder.furn('plant_tall', 1, 10, { variant: 'monstera', order: 0.21 });
  builder.furn('floor_lamp', 8, 10, { order: 0.32 });
  builder.furn('trash_bin', 6, 6, { order: 0.6 });
}

/** Builds the break room that replaces the restrooms in the compact core. */
export function layoutBreakRoom(): AreaLayout {
  const builder = new AreaBuilder(LOUNGE_ID, 'lounge', { x: 0, y: SOUTH_Y, w: CORE_ROOM_W, h: CORE_ROOM_H });
  addShell(builder);
  addKitchenette(builder);
  addLivingArea(builder);
  addFiller(builder);
  return builder.build();
}
