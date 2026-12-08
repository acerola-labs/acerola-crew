// The cafe: a counter with coffee machines on the north wall, vending machine, a long communal table and bistro tables by the windows.
import { COL_W, NORTH_Y } from '../constants.data';
import { AreaBuilder } from './builder.module';
import { CAFE_ID, CORE_ROOM_H, CORE_ROOM_W, CORE_WALLS, FLOOR_TOP_ROW, INTERIOR_W, INTERIOR_X } from './core.data';
import { addBistroTable, addGlassPartitions, addSideCaps } from './core-shell.util';
import type { AreaLayout } from './types.type';

const FLOOR_SEED = 301;
const COMMUNITY_TABLE_SEATS = 6;
/** Local columns of the glass partitions that leave the middle of the south side open. */
const GLASS_COLUMNS = [1, 2, 3, 4, 5, 10, 11, 12, 13, 14];
/** Local (column, row) of the two bistro tables by the windows. */
const BISTRO_TABLES = [
  { x: 12, y: 5 },
  { x: 12, y: 8 },
];

/** Floor, marble splashback behind the counter, light wall with windows, and side walls. */
function addShell(builder: AreaBuilder): void {
  const wall = CORE_WALLS.cafe;
  builder.floor('tile_check', { lx: 0, ly: 0, w: CORE_ROOM_W, h: CORE_ROOM_H }, FLOOR_SEED);
  builder.face({ lx: 0.5, w: 9 }, CORE_WALLS.cafeSplash);
  builder.face({ lx: 9.5, w: 6 }, wall);
  addSideCaps(builder, wall);
}

/** The counter against the north wall: fridge, sink, coffee machines, microwave, plus the wall items above it. */
function addCounter(builder: AreaBuilder): void {
  builder.furn('fridge', 1, 2, { order: 0.2 });
  builder.spot('fridge', 1, 3, { dir: 'up', dy: -3 });
  builder.furn('counter', 2, 2, { variant: 'drawers', order: 0.22 });
  builder.furn('counter_sink', 3, 2, { order: 0.24 });
  builder.spot('sink', 3, 3, { dir: 'up', dy: -3 });
  builder.furn('counter', 4, 2, { variant: 'plain', order: 0.26 });
  for (const column of [5, 6]) {
    const machine = builder.furn('coffee_machine', column, 2, { order: 0.28 });
    builder.spot('coffee', column, 3, { dir: 'up', dy: -3, furnitureId: machine });
  }
  builder.furn('microwave', 7, 2, { order: 0.3 });
  builder.furn('counter', 8, 2, { variant: 'drawers', order: 0.32 });
  builder.wall('shelf_wall', 3, undefined, { order: 0.4 });
  // The coffee menu above the machines.
  builder.wall('poster', 5.5, 'coffee', { order: 0.45 });
  builder.wall('clock', 7.5, undefined, { order: 0.6 });
}

/** Vending machine, water cooler and the windows (nothing tall in front of them). */
function addVendingAndWindows(builder: AreaBuilder): void {
  const vending = builder.furn('vending_machine', 9, 2, { order: 0.34 });
  builder.spot('snack', 9, 3, { dir: 'up', dy: -3, furnitureId: vending });
  builder.furn('water_cooler', 10, 2, { order: 0.36 });
  builder.spot('water', 10, 3, { dir: 'up', dy: -3 });
  builder.wall('window', 12, undefined, { order: 0.4 });
  builder.wall('window', 14.25, undefined, { order: 0.45 });
  builder.spot('window', 11, 2, { dir: 'up', dx: 8, dy: 1 });
  builder.spot('window', 13, 2, { dir: 'up', dx: 12, dy: 1 });
}

/** Long communal table in the middle, on a rug, with chairs on both sides. */
function addCommunityTable(builder: AreaBuilder): void {
  builder.rug({ lx: 2.6, ly: 4.15, w: 8.8, h: 3.7 }, '#b98a5e', 302);
  builder.furn('meeting_table', 4, 5, { order: 0.5 });
  builder.furn('meeting_table', 7, 5, { order: 0.51 });
  for (let i = 0; i < COMMUNITY_TABLE_SEATS; i++) {
    const column = 4 + i;
    builder.seat('cafe_seat', column, 4, { furniture: 'cafe_chair', dir: 'down', variant: 'down', order: 0.55 + i * 0.01 });
    builder.seat('cafe_seat', column, 7, { furniture: 'cafe_chair', dir: 'up', variant: 'up', order: 0.62 + i * 0.01 });
  }
  builder.furn('plant_small', 3, 5, { variant: 'flower', order: 0.52 });
}

/** Bistro tables by the windows and the plants and bin in the corners. */
function addBistroCorner(builder: AreaBuilder): void {
  BISTRO_TABLES.forEach((table, i) => addBistroTable(builder, table.x, table.y, i));
  builder.furn('plant_tall', 1, 10, { variant: 'monstera', order: 0.2 });
  builder.furn('plant_tall', 14, 10, { variant: 'ficus', order: 0.21 });
  builder.furn('trash_bin', 1, 6, { order: 0.6 });
}

/** Builds the cafe area (second column, north side of the corridor). */
export function layoutCafe(): AreaLayout {
  const builder = new AreaBuilder(CAFE_ID, 'cafe', { x: COL_W, y: NORTH_Y, w: CORE_ROOM_W, h: CORE_ROOM_H });
  addShell(builder);
  addCounter(builder);
  addVendingAndWindows(builder);
  addCommunityTable(builder);
  addBistroCorner(builder);
  // Open to the corridor through glass.
  addGlassPartitions(builder, GLASS_COLUMNS);
  builder.walk(INTERIOR_X, FLOOR_TOP_ROW, INTERIOR_W, CORE_ROOM_H - FLOOR_TOP_ROW);
  builder.spot('talk', 7, 9, { dir: 'right', group: 'talk:copa', dx: -1 });
  builder.spot('talk', 8, 9, { dir: 'left', group: 'talk:copa', dx: 1 });
  builder.area.shade = undefined;
  return builder.build();
}
