// The two lower corners of a project room (rows 9-10; the door passage, columns 6-9, stays free).
import { BEANBAGS, PLANTS_SMALL, PLANTS_TALL } from './room.data';
import type { RoomContext } from './room-context.module';
import { shade, type CornerStyle } from './room-variant.util';

/** Where a corner is: its first column and its drawing order base. */
interface CornerSpot {
  firstColumn: number;
  order: number;
  isLeft: boolean;
}

const LEFT_CORNER_COLUMN = 1;
const RIGHT_CORNER_COLUMN = 10;
const CORNER_ROW = 10;
const STAND_ROW = 9;
const RIGHT_CORNER_ORDER_SHIFT = 0.05;
const BASE_ORDER = 0.2;

/** Rest corner: a rug, two beanbags (also extra seats) and plants. */
function addRestCorner(context: RoomContext, corner: CornerSpot): void {
  const { room, pick, theme } = context;
  const { firstColumn, order } = corner;
  room.rug({ lx: firstColumn + 0.5, ly: 8.85, w: 4, h: 2 }, shade(theme.carpet, 0.35), context.seed + 3);
  room.seat('nook', firstColumn + 1, CORNER_ROW, { furniture: 'beanbag', dir: 'up', variant: pick(BEANBAGS), order: order + 0.4 });
  room.seat('nook', firstColumn + 3, CORNER_ROW, { furniture: 'beanbag', dir: 'up', variant: pick(BEANBAGS), order: order + 0.41 });
  room.furn('plant_small', firstColumn + 2, CORNER_ROW, { variant: pick(PLANTS_SMALL), order });
  room.furn('plant_tall', corner.isLeft ? firstColumn : firstColumn + 4, CORNER_ROW, { variant: pick(PLANTS_TALL), order: order + 0.01 });
}

/** Printing station with binder shelves and a filing cabinet. */
function addPrintCorner(context: RoomContext, corner: CornerSpot): void {
  const { room } = context;
  const { firstColumn, order } = corner;
  room.furn('printer', firstColumn, CORNER_ROW, { order });
  room.furn('binder_shelf', firstColumn + 1, CORNER_ROW, { order: order + 0.01 });
  room.furn('binder_shelf', firstColumn + 2, CORNER_ROW, { order: order + 0.02 });
  room.furn('filing_cabinet', firstColumn + 3, CORNER_ROW, { order: order + 0.03 });
  room.furn('trash_bin', firstColumn + 4, CORNER_ROW, { order: order + 0.04 });
}

/** Green corner with a lamp and a reading armchair. */
function addGreenCorner(context: RoomContext, corner: CornerSpot): void {
  const { room, pick } = context;
  const { firstColumn, order } = corner;
  room.furn('plant_tall', firstColumn, CORNER_ROW, { variant: pick(PLANTS_TALL), order });
  room.furn('floor_lamp', firstColumn + 1, CORNER_ROW, { order: order + 0.01 });
  room.seat('nook', firstColumn + 2, CORNER_ROW, { furniture: 'armchair', dir: 'up', variantIsDir: true, order: order + 0.4 });
  room.furn('plant_small', firstColumn + 3, CORNER_ROW, { variant: pick(PLANTS_SMALL), order: order + 0.02 });
  room.furn('plant_tall', firstColumn + 4, CORNER_ROW, { variant: pick(PLANTS_TALL), order: order + 0.03 });
}

/** Standing desk with a laptop (a standing workplace facing the camera). */
function addStandDeskCorner(context: RoomContext, corner: CornerSpot): void {
  const { room, pick } = context;
  const { firstColumn, order } = corner;
  room.furn('cafe_table', firstColumn + 2, CORNER_ROW, { order });
  room.spot('stand', firstColumn + 2, STAND_ROW, { dir: 'down', dy: -1 });
  room.furn('plant_small', firstColumn + 4, CORNER_ROW, { variant: pick(PLANTS_SMALL), order: order + 0.01 });
  room.furn('trash_bin', firstColumn, CORNER_ROW, { order: order + 0.02 });
}

/** Standing spots next to a low filing cabinet. */
function addStandsCorner(context: RoomContext, corner: CornerSpot): void {
  const { room, pick } = context;
  const { firstColumn, order } = corner;
  room.furn('filing_cabinet', firstColumn + 4, CORNER_ROW, { order });
  room.furn('plant_small', firstColumn, CORNER_ROW, { variant: pick(PLANTS_SMALL), order: order + 0.01 });
  room.spot('stand', firstColumn + 1, STAND_ROW, { dir: 'up', dy: -2 });
  room.spot('stand', firstColumn + 2, STAND_ROW, { dir: 'up', dy: -2 });
}

const CORNER_BUILDERS: Record<CornerStyle, (context: RoomContext, corner: CornerSpot) => void> = {
  rest: addRestCorner,
  print: addPrintCorner,
  green: addGreenCorner,
  standdesk: addStandDeskCorner,
  stands: addStandsCorner,
};

/** Furnishes both lower corners (left first, then right) with the styles of the room variant. */
export function addCorners(context: RoomContext): void {
  const { left, right } = context.variant;
  CORNER_BUILDERS[left](context, { firstColumn: LEFT_CORNER_COLUMN, order: BASE_ORDER, isLeft: true });
  CORNER_BUILDERS[right](context, { firstColumn: RIGHT_CORNER_COLUMN, order: BASE_ORDER + RIGHT_CORNER_ORDER_SHIFT, isLeft: false });
}
