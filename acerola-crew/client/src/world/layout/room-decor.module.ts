// The wall items and the supporting furniture (shelf, plants, side column) of a project room.
import { DOOR_X } from '../constants.data';
import { PLANTS_SMALL, PLANTS_TALL, POSTERS } from './room.data';
import type { RoomContext } from './room-context.module';
import type { Side } from './geometry.util';

const SIGN_CENTER: Record<Side, number> = { north: 8, south: 10.5 };
const WHITEBOARD_SPOT_COLUMN: Record<Side, number> = { north: 4, south: 2 };
const SHELF_COLUMN: Record<Side, number> = { north: 1, south: 4 };
const SIDE_COLUMN = 14;
/** Row of the baseboard of the south wall's low wall, where the north rooms' light switch sits. */
const LOW_WALL_ROW = 12;
const SUPPORT_COLUMN_STYLES = 3;

/** Wall items of a room whose door is on the south wall (the room is north of the corridor). */
function addNorthWallItems(context: RoomContext): void {
  const { room, pick } = context;
  room.wallItem('whiteboard', 4.5, undefined, { order: 0.6 });
  room.wallItem('clock', 10, undefined, { order: 0.7 });
  room.wallItem('poster', 11.1, pick(POSTERS), { order: 0.5 });
  room.wallItem('window', 12.75, undefined, { order: 0.4 });
  // Light switch beside the door, on the low wall (inside).
  room.wallItem('light_switch', DOOR_X - 0.5, 'on', { ly: LOW_WALL_ROW, on: 'south', order: 0.8 });
  room.spot('switch', DOOR_X - 1, 10, { dir: 'down', dy: -1 });
}

/** Wall items of a room whose door is on the north face (the room is south of the corridor). */
function addSouthWallItems(context: RoomContext): void {
  const { room, pick } = context;
  room.wallItem('whiteboard', 2.5, undefined, { order: 0.6 });
  room.wallItem('light_switch', DOOR_X - 0.5, 'on', { order: 0.8 });
  room.wallItem('clock', 12.3, undefined, { order: 0.7 });
  room.wallItem('poster', 13.35, pick(POSTERS), { order: 0.5 });
  room.spot('switch', DOOR_X - 1, 2, { dir: 'up', dy: -3 });
}

const WALL_ITEM_BUILDERS: Record<Side, (context: RoomContext) => void> = {
  north: addNorthWallItems,
  south: addSouthWallItems,
};

/** Name sign, whiteboard, clock, poster, switch and the whiteboard spot. */
export function addWallItems(context: RoomContext): void {
  const { room, builder, side } = context;
  builder.area.signId = room.wallItem('sign', SIGN_CENTER[side], undefined, { order: 0.95 });
  WALL_ITEM_BUILDERS[side](context);
  room.spot('whiteboard', WHITEBOARD_SPOT_COLUMN[side], 2, { dir: 'up', dx: 8, dy: 2 });
}

/** Column against the east wall: binders, printer and lamp. */
function addPrinterColumn(context: RoomContext): void {
  const { room } = context;
  room.furn('binder_shelf', SIDE_COLUMN, 4, { order: 0.3 });
  room.furn('printer', SIDE_COLUMN, 6, { order: 0.32 });
  room.furn('floor_lamp', SIDE_COLUMN, 8, { order: 0.34 });
}

/** Column against the east wall: two binder shelves and a lamp. */
function addBinderColumn(context: RoomContext): void {
  const { room } = context;
  room.furn('binder_shelf', SIDE_COLUMN, 4, { order: 0.3 });
  room.furn('binder_shelf', SIDE_COLUMN, 5, { order: 0.31 });
  room.furn('floor_lamp', SIDE_COLUMN, 8, { order: 0.34 });
}

/** Column against the east wall: lamp, filing cabinet and a tall plant. */
function addCabinetColumn(context: RoomContext): void {
  const { room, pick } = context;
  room.furn('floor_lamp', SIDE_COLUMN, 4, { order: 0.3 });
  room.furn('filing_cabinet', SIDE_COLUMN, 6, { order: 0.32 });
  room.furn('plant_tall', SIDE_COLUMN, 8, { variant: pick(PLANTS_TALL), order: 0.34 });
}

const SUPPORT_COLUMNS: readonly ((context: RoomContext) => void)[] = [addPrinterColumn, addBinderColumn, addCabinetColumn];

/** Shelf on the north wall (never covering the board, sign or window), a plant, and one of the three side columns. */
export function addSupportFurniture(context: RoomContext): void {
  const { room, side, north, pick, rng } = context;
  const tallPlant = pick(PLANTS_TALL);
  const shelfColumn = SHELF_COLUMN[side];
  room.furn('bookshelf', shelfColumn, 2, { order: 0.25 });
  room.spot('shelf', shelfColumn, 3, { dir: 'up', dx: 8, dy: -2 });
  room.furn('plant_tall', SIDE_COLUMN, 2, { variant: tallPlant, order: 0.2 });
  if (north) room.spot('window', 12, 2, { dir: 'up', dx: 12, dy: 1 });
  else room.furn('plant_small', 1, 2, { variant: pick(PLANTS_SMALL), order: 0.22 });
  SUPPORT_COLUMNS[Math.floor(rng() * SUPPORT_COLUMN_STYLES)](context);
}
