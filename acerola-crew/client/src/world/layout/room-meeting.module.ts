// The meeting corner of a project room (extra seats for subagents), in the three styles the seed can pick.
import type { Dir } from '../../art/api.type';
import { BEANBAGS, PLANTS_SMALL } from './room.data';
import type { RoomContext } from './room-context.module';
import { shade, type MeetingStyle } from './room-variant.util';

/** Where a stool goes and which way it faces. */
interface StoolSpot {
  column: number;
  row: number;
  dir: Dir;
  order: number;
}

/** A stool at the given spot. */
function addStool(context: RoomContext, stool: StoolSpot): void {
  context.room.seat('stool', stool.column, stool.row, { furniture: 'stool', dir: stool.dir, order: stool.order });
}

/** A rectangular meeting table with a stool at each corner. */
function addTableMeeting(context: RoomContext): void {
  context.room.furn('meeting_table', 10, 5, { order: 0.45 });
  addStool(context, { column: 10, row: 4, dir: 'down', order: 0.65 });
  addStool(context, { column: 12, row: 4, dir: 'down', order: 0.66 });
  addStool(context, { column: 10, row: 7, dir: 'up', order: 0.67 });
  addStool(context, { column: 12, row: 7, dir: 'up', order: 0.68 });
}

/** Two round tables with two stools each (diagonal, so people can walk between them). */
function addRoundMeeting(context: RoomContext): void {
  const { room, pick } = context;
  room.furn('cafe_table', 11, 4, { order: 0.45 });
  addStool(context, { column: 10, row: 4, dir: 'right', order: 0.65 });
  addStool(context, { column: 12, row: 4, dir: 'left', order: 0.66 });
  room.furn('cafe_table', 11, 7, { order: 0.46 });
  addStool(context, { column: 10, row: 7, dir: 'right', order: 0.67 });
  addStool(context, { column: 12, row: 7, dir: 'left', order: 0.68 });
  room.furn('plant_small', 12, 5, { variant: pick(PLANTS_SMALL), order: 0.47 });
}

/** A nook with armchairs and beanbags around a coffee table (no meeting table). */
function addLoungeMeeting(context: RoomContext): void {
  const { room, pick, theme } = context;
  room.rug({ lx: 9.6, ly: 3.7, w: 4.8, h: 4.6 }, shade(theme.carpet2, 0.25), context.seed + 2);
  room.furn('coffee_table', 10, 5, { order: 0.45 });
  room.seat('nook', 9, 5, { furniture: 'armchair', dir: 'right', variantIsDir: true, order: 0.65 });
  room.seat('nook', 12, 5, { furniture: 'armchair', dir: 'left', variantIsDir: true, order: 0.66 });
  room.seat('nook', 10, 7, { furniture: 'beanbag', dir: 'up', variant: pick(BEANBAGS), order: 0.67 });
  room.seat('nook', 11, 7, { furniture: 'beanbag', dir: 'up', variant: pick(BEANBAGS), order: 0.68 });
  room.seat('nook', 11, 3, { furniture: 'beanbag', dir: 'down', variant: pick(BEANBAGS), order: 0.69 });
}

const MEETING_BUILDERS: Record<MeetingStyle, (context: RoomContext) => void> = {
  table: addTableMeeting,
  round: addRoundMeeting,
  lounge: addLoungeMeeting,
};

/** Furnishes the meeting corner in the style the room variant calls for. */
export function addMeetingCorner(context: RoomContext): void {
  MEETING_BUILDERS[context.variant.meeting](context);
}
