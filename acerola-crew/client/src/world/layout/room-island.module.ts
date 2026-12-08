// The work island of a project room: 3x2 desks face to face (columns 2-7, rows 4-7) with a chair at each desk.
import { TILE } from '../constants.data';
import type { RoomContext } from './room-context.module';

const DESK_PAIRS = 3;
const FIRST_DESK_COLUMN = 2;
const DESK_STRIDE = 2;
/** Seat preference of each desk pair (the south chair gets this rank, the north chair the next one). */
const PAIR_RANKS = [2, 0, 4];
const NORTH_CHAIR_ROW = 4;
const NORTH_DESK_ROW = 5;
const SOUTH_DESK_ROW = 6;
const SOUTH_CHAIR_ROW = 7;

/** One pair of facing desks with their two chairs. */
function addDeskPair(context: RoomContext, pairIndex: number): void {
  const { room, theme } = context;
  const column = FIRST_DESK_COLUMN + pairIndex * DESK_STRIDE;
  const back = room.furn('desk_back', column, NORTH_DESK_ROW, {
    variant: theme.deskVariant,
    order: 0.35 + pairIndex * 0.05,
    seat: `N${pairIndex}`,
  });
  const front = room.furn('desk', column, SOUTH_DESK_ROW, {
    variant: theme.deskVariant,
    order: 0.4 + pairIndex * 0.05,
    seat: `S${pairIndex}`,
  });
  const shared = { variant: theme.chairVariant, dx: TILE / 2 };
  room.seat('desk', column, NORTH_CHAIR_ROW, {
    ...shared,
    furniture: 'office_chair_front',
    dir: 'down',
    deskId: back,
    rank: PAIR_RANKS[pairIndex] + 1,
    side: 'N',
    order: 0.55 + pairIndex * 0.03,
  });
  room.seat('desk', column, SOUTH_CHAIR_ROW, {
    ...shared,
    furniture: 'office_chair',
    dir: 'up',
    deskId: front,
    rank: PAIR_RANKS[pairIndex],
    side: 'S',
    order: 0.6 + pairIndex * 0.03,
  });
}

/** The island of six desks and the bin next to it. */
export function addWorkIsland(context: RoomContext): void {
  for (let pairIndex = 0; pairIndex < DESK_PAIRS; pairIndex++) addDeskPair(context, pairIndex);
  context.room.furn('trash_bin', 9, 6, { order: 0.7 });
}
