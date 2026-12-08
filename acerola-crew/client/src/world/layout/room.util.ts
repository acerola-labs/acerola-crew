// Layout of a project room (16x12 tiles with its own walls).
//
//   rows 0-1    face of the north wall (rooms south of the corridor: with the door passage)
//   rows 2-10   floor (14x9 interior: columns 1-14)
//   row 11      south wall (rooms north of the corridor: with the door to the corridor)
//
// A face-to-face island of 6 seats (3 desks to the south, back to the camera; 3 desk_backs to the north, facing it), a kanban board,
// a name sign and decoration. So that rooms are not identical, the room seed picks: the side of the island (mirrored layout), the kind
// of meeting corner (rectangular table, small round tables or an armchair nook), the corners of the lower part (rest, printing,
// green, standing desk) and the support column against the wall. Each of those lives in its own module; this one only sequences them.
import type { RoomTheme } from '../../art/api.type';
import { COL_W, DOOR_W, DOOR_X, ROOM_H, TILE } from '../constants.data';
import { addCorners } from './room-corners.module';
import { createRoomContext, type RoomContext, type RoomInput } from './room-context.module';
import { addSupportFurniture, addWallItems } from './room-decor.module';
import { addWorkIsland } from './room-island.module';
import { addMeetingCorner } from './room-meeting.module';
import { shade } from './room-variant.util';
import type { AreaLayout, TileRect } from './types.type';

export { type RoomInput } from './room-context.module';
export { roomVariant, type CornerStyle, type MeetingStyle, type RoomVariant } from './room-variant.util';

const WALL_INSET = 0.5;
const WALL_FACE_W = COL_W - 2 * WALL_INSET;
const SOUTH_WALL_ROW = ROOM_H - 1;
const INTERIOR_TOP_ROW = 2;
const INTERIOR_X = 1;
const INTERIOR_W = COL_W - 2 * INTERIOR_X;
/** Rows of the door passage: one tile in the south wall, or the two rows of the north face. */
const SOUTH_DOOR_H = 1;
const NORTH_DOOR_H = 2;
const FLOOR_RUG_ENTRANCE_SEED_SHIFT = 1;

/** Floor, the theme's carpet under the island and the little rug at the entrance. */
function addFloorAndRugs(context: RoomContext): void {
  const { room, builder, theme, seed, north } = context;
  // Light porcelain tiles (the restroom is the one with ceramic); a slight theme tint gives each room its identity.
  builder.floor('marble', { lx: 0, ly: 0, w: COL_W, h: ROOM_H }, seed);
  builder.area.floorTint = theme.carpet;
  room.rug({ lx: 1.5, ly: 3.25, w: 7, h: 5.5 }, theme.carpet, seed);
  room.rug(
    { lx: DOOR_X - 0.25, ly: north ? 9.5 : 2, w: DOOR_W + 0.5, h: 1.25 },
    shade(theme.carpet2, -0.1),
    seed + FLOOR_RUG_ENTRANCE_SEED_SHIFT,
  );
}

/** The walls of the room: the door sits on the south wall for north rooms and on the north face for south rooms. */
function addWalls(context: RoomContext): void {
  const { builder, theme, north } = context;
  const wall = theme.wall;
  const door = { lx: DOOR_X, w: DOOR_W };
  const span = { lx: WALL_INSET, w: WALL_FACE_W };
  if (north) {
    builder.face(span, wall);
    builder.south({ ...span, ly: 11 }, wall, [door]);
  } else {
    builder.face(span, wall, [door]);
    builder.south({ ...span, ly: SOUTH_WALL_ROW }, { ...wall, exterior: true });
    // Door frame in the passage (the north face shows the opening).
    builder.wall('door_frame', DOOR_X + DOOR_W / 2, undefined, { order: 0.05 });
  }
  builder.cap({ lx: 0, ly: 0, w: WALL_INSET, h: ROOM_H }, wall);
  builder.cap({ lx: COL_W - WALL_INSET, ly: 0, w: WALL_INSET, h: ROOM_H }, wall);
}

/** The interior and the door passage as walkable tiles, and the door rectangle of the area. */
function addWalkableAndDoor(context: RoomContext): void {
  const { builder, rect, north } = context;
  builder.walk(INTERIOR_X, INTERIOR_TOP_ROW, INTERIOR_W, ROOM_H - INTERIOR_TOP_ROW - 1);
  const door: TileRect = north
    ? { x: rect.x + DOOR_X, y: rect.y + SOUTH_WALL_ROW, w: DOOR_W, h: SOUTH_DOOR_H }
    : { x: rect.x + DOOR_X, y: rect.y, w: DOOR_W, h: NORTH_DOOR_H };
  builder.area.door = door;
  builder.walk(door.x - rect.x, door.y - rect.y, door.w, door.h);
}

/** Standing spots (subagents without a seat work here; they also serve as conversation spots). */
function addStandingSpots(context: RoomContext): void {
  const { room } = context;
  room.spot('stand', 9, 3, { dir: 'left' });
  room.spot('stand', 1, 7, { dir: 'right' });
  room.spot('stand', 13, 9, { dir: 'up', dy: -2 });
}

/** The shaded rectangle when the light is off (north rooms: the low wall of the south side stays light). */
function addLightShade(context: RoomContext): void {
  const { builder, rect, north } = context;
  const pixels = { x: rect.x * TILE, y: rect.y * TILE, w: rect.w * TILE, h: rect.h * TILE };
  builder.area.shade = north ? { ...pixels, h: pixels.h - TILE } : pixels;
}

/** Builds the layout of a project room for a slot, with the theme chosen for the project. */
export function layoutProjectRoom(input: RoomInput, theme: RoomTheme): AreaLayout {
  const context = createRoomContext(input, theme);
  addFloorAndRugs(context);
  addWalls(context);
  addWalkableAndDoor(context);
  addWallItems(context);
  addWorkIsland(context);
  addMeetingCorner(context);
  addSupportFurniture(context);
  addCorners(context);
  addStandingSpots(context);
  addLightShade(context);
  return context.builder.build();
}
