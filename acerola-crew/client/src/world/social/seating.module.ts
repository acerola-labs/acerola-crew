// Where each kind of gathering sits: the seats for N participants (TV sofas, ping-pong table, pantry table, restroom sinks...) and
// the free place for latecomers. Several plans consume the character's rng, so they must be asked in the same order as before.
import type { Dir } from '../../art/api.type';
import { TILE } from '../constants.data';
import { CAFE_ID, LOUNGE_ID, RESTROOM_ID } from '../layout/core/core.module';
import type { SpotDef } from '../layout/types.type';
import { FREE } from '../path/grid.module';
import { facing, type Character } from '../sim/character.module';
import { active, KINDS, type GatherKind, type Gathering } from './gathering/gathering.module';
import type { SocialStage } from './stage.module';

/** Places of a gathering: one spot per initial participant plus extras for latecomers. */
export interface SeatPlan {
  seats: SpotDef[];
  /** Every spot the gathering reserves (includes `seats`). */
  pool: SpotDef[];
}

/** A tile to stand on, looking at the players. */
export interface StandingTile {
  x: number;
  y: number;
  dir: Dir;
}

/** What a seating rule needs to know. */
interface SeatRequest {
  stage: SocialStage;
  count: number;
  char: Character;
  /** Whether a spot is free for this character and not held by another gathering. */
  free: (spot: SpotDef) => boolean;
}

type SeatRule = (request: SeatRequest) => SeatPlan | null;

const byColumn = (first: SpotDef, second: SpotDef) => first.tx - second.tx;

/** Index of the first spot whose right neighbour is the next one in the list (side by side), or -1. */
function sideBySideIndex(spots: readonly SpotDef[]): number {
  return spots.findIndex((spot, index) => index + 1 < spots.length && spots[index + 1].tx === spot.tx + 1);
}

/** The lounge seats that are free: the sofas (left to right) and the armchairs. */
function loungeSeats({ stage, free }: SeatRequest): { sofa: SpotDef[]; chairs: SpotDef[] } {
  const spots = stage.sim.spots;
  const seats = [...spots.ofKind('sofa'), ...spots.ofKind('armchair')].filter((spot) => spot.areaId === LOUNGE_ID && free(spot));
  return { sofa: seats.filter((spot) => spot.kind === 'sofa').sort(byColumn), chairs: seats.filter((spot) => spot.kind !== 'sofa') };
}

const tvSeats: SeatRule = (request) => {
  if (request.stage.tvBusy()) return null;
  const { sofa, chairs } = loungeSeats(request);
  const order = [...sofa, ...chairs];
  if (order.length < request.count) return null;
  return { seats: order.slice(0, request.count), pool: order };
};

/** The two players side by side on the sofa, facing the TV. */
const videogameSeats: SeatRule = (request) => {
  if (request.stage.tvBusy()) return null;
  const { sofa, chairs } = loungeSeats(request);
  const first = sideBySideIndex(sofa);
  if (first < 0) return null;
  const pair = [sofa[first], sofa[first + 1]];
  const rest = [...sofa.filter((spot) => !pair.includes(spot)), ...chairs];
  if (request.count > 2 + rest.length) return null;
  return { seats: [...pair, ...rest.slice(0, request.count - 2)], pool: [...pair, ...rest] };
};

const arcadeSeats: SeatRule = ({ stage, count, free }) => {
  const machines = stage.sim.spots.ofKind('arcade').filter(free);
  return machines.length >= 2 && count <= 2 ? { seats: machines.slice(0, 2), pool: machines.slice(0, 2) } : null;
};

const pingPongSeats: SeatRule = ({ stage, count, free }) => {
  const spots = stage.sim.spots;
  const table = spots.findFreeGroup('pingpong', { filter: (group) => group.every(free) });
  if (!table) return null;
  const watchPoints = spots.ofKind('watch').filter(free);
  if (count > 2 + watchPoints.length) return null;
  return { seats: [...table, ...watchPoints].slice(0, count), pool: [...table, ...watchPoints] };
};

/** A conversation group (also used by rock-paper-scissors). */
const talkSeats: SeatRule = ({ stage, char, free }) => {
  const group = stage.sim.spots.findFreeGroup('talk', { rng: char.rng, filter: (candidate) => candidate.every(free) });
  if (!group) return null;
  return { seats: [...group], pool: [...group] };
};

/** Pairs of chairs facing each other: the long table (north/south) and the small tables (west/east). */
function facingPairs(seats: readonly SpotDef[]): SpotDef[][] {
  const seatAt = (x: number, y: number, dir: Dir) => seats.find((seat) => seat.tx === x && seat.ty === y && seat.dir === dir);
  const pairs: SpotDef[][] = [];
  for (const seat of seats) {
    const opposite =
      seat.dir === 'down' ? seatAt(seat.tx, seat.ty + 3, 'up') : seat.dir === 'right' ? seatAt(seat.tx + 2, seat.ty, 'left') : undefined;
    if (opposite) pairs.push([seat, opposite]);
  }
  return pairs;
}

/** Blocks of four on the long table: two neighbouring pairs, as [near, near, far, far]. */
function neighbouringBlocks(pairs: readonly SpotDef[][]): SpotDef[][] {
  const blocks: SpotDef[][] = [];
  for (const first of pairs) {
    if (first[0].dir !== 'down') continue;
    const second = pairs.find((pair) => pair[0].dir === 'down' && pair[0].tx === first[0].tx + 1);
    if (second) blocks.push([first[0], second[0], first[1], second[1]]);
  }
  return blocks;
}

/**
 * Pantry table: pairs of chairs facing each other (long table: north/south; small tables: west/east).
 * For 3 or 4, two neighbouring pairs of the long table.
 */
const kitchenSeats: SeatRule = ({ stage, count, char, free }) => {
  // in the pantry or, in the compact core, at the small tables of the lounge
  const seats = stage.sim.spots.ofKind('cafe_seat').filter((seat) => seat.areaId === CAFE_ID || seat.areaId === LOUNGE_ID);
  const freePairs = facingPairs(seats).filter((pair) => pair.every(free));
  if (!freePairs.length) return null;
  if (count <= 2) {
    const pair = freePairs[Math.floor(char.rng() * freePairs.length)];
    return { seats: pair, pool: pair };
  }
  const blocks = neighbouringBlocks(freePairs);
  if (!blocks.length) return null;
  const block = blocks[Math.floor(char.rng() * blocks.length)];
  // the first two face each other, then the neighbours
  const order = [block[0], block[2], block[1], block[3]];
  return { seats: order.slice(0, count), pool: order };
};

/** The restroom sinks: one alone, or two side by side. */
const mirrorSeats: SeatRule = ({ stage, count, char, free }) => {
  const sinks = stage.sim.spots
    .ofKind('sink')
    .filter((sink) => sink.areaId === RESTROOM_ID && free(sink))
    .sort(byColumn);
  if (count === 1) return sinks.length ? { seats: [sinks[Math.floor(char.rng() * sinks.length)]], pool: [] } : null;
  const first = sideBySideIndex(sinks);
  return first < 0 ? null : { seats: [sinks[first], sinks[first + 1]], pool: [] };
};

const SEAT_RULES: Readonly<Record<GatherKind, SeatRule>> = {
  tv: tvSeats,
  videogame: videogameSeats,
  arcade: arcadeSeats,
  pingpong: pingPongSeats,
  talk: talkSeats,
  rps: talkSeats,
  kitchen: kitchenSeats,
  mirror: mirrorSeats,
};

/** Whether a spot is held by some gathering (its owner tag starts with `g:`). */
function heldByGathering(stage: SocialStage, spotId: string): boolean {
  const owner = stage.sim.spots.ownerOf(spotId);
  return !!owner && owner.startsWith('g:');
}

/** Seats for `count` participants of a gathering of this kind (null = no free place right now). */
export function planSeats(stage: SocialStage, kind: GatherKind, count: number, char: Character): SeatPlan | null {
  const free = (spot: SpotDef) => stage.sim.spots.isFree(spot.id, char.id) && !heldByGathering(stage, spot.id);
  return SEAT_RULES[kind]({ stage, count, char, free });
}

/** Kinds that nobody can join once they have started. */
const CLOSED_KINDS: ReadonlySet<GatherKind> = new Set<GatherKind>(['talk', 'arcade', 'mirror']);

/** Whether latecomers may join a gathering of this kind at all. */
export function isOpenKind(kind: GatherKind): boolean {
  return !CLOSED_KINDS.has(kind);
}

/** The cost of standing in each row around the players: the back row first (face to the camera), then the sides. */
const ROW_COST: Readonly<Record<number, number>> = { [-1]: 0, [-2]: 1.2, [1]: 2.5, [0]: 2, [2]: 4 };
const ROWS = [-2, -1, 0, 1, 2];
const COLUMN_RANGE = [-2, -1, 0, 1, 2, 3];
/** Penalty for standing right behind a player (hidden behind them). */
const HIDDEN_PENALTY = 3;

/** Tiles that are taken: by other members standing, or in someone's way. */
function takenTiles(gathering: Gathering, busy: ReadonlySet<number>, width: number): Set<number> {
  const taken = new Set(busy);
  for (const member of gathering.members) if (member.tile && !member.left) taken.add(member.tile.y * width + member.tile.x);
  return taken;
}

/** Free standing tile near the players (the rock-paper-scissors audience), looking at them. */
export function standNear(stage: SocialStage, gathering: Gathering, char: Character): StandingTile | null {
  const sim = stage.sim;
  const players = gathering.members.filter((member) => member.role === 'player' && !member.left);
  const spots = players.map((member) => (member.spot ? sim.spots.get(member.spot) : undefined)).filter((spot): spot is SpotDef => !!spot);
  if (!spots.length) return null;
  const centerX = spots.reduce((sum, spot) => sum + spot.tx, 0) / spots.length;
  const centerY = spots.reduce((sum, spot) => sum + spot.ty, 0) / spots.length;
  const grid = sim.building.grid;
  const taken = takenTiles(gathering, sim.busyTiles(char.id), grid.w);
  let best: { x: number; y: number } | null = null;
  let bestCost = Infinity;
  for (const dy of ROWS) {
    for (const dx of COLUMN_RANGE) {
      const x = Math.round(centerX) + dx;
      const y = Math.round(centerY) + dy;
      if (grid.get(x, y) !== FREE || taken.has(y * grid.w + x) || spots.some((spot) => spot.tx === x && spot.ty === y)) continue;
      const hidden = spots.some((spot) => spot.tx === x && spot.ty === y + 1);
      const cost = Math.abs(x + 0.5 - centerX) + ROW_COST[dy] + (hidden ? HIDDEN_PENALTY : 0);
      if (cost >= bestCost) continue;
      bestCost = cost;
      best = { x, y };
    }
  }
  if (!best) return null;
  return { ...best, dir: facing(best.x * TILE, best.y * TILE, centerX * TILE, centerY * TILE) };
}

/** Free place for one more in the gathering: a pool spot (TV, audience, pantry) or a standing tile. undefined = no room. */
export function openSpotFor(stage: SocialStage, gathering: Gathering, char: Character): SpotDef | null | undefined {
  if (gathering.phase === 'final' || gathering.phase === 'ended') return undefined;
  if (!isOpenKind(gathering.kind)) return undefined;
  if (active(gathering).length >= KINDS[gathering.kind].max) return undefined;
  const used = new Set(active(gathering).map((member) => member.spot));
  for (const id of gathering.pool) if (!used.has(id)) return stage.sim.spots.get(id) ?? undefined;
  if (gathering.kind === 'rps') return standNear(stage, gathering, char) ? null : undefined;
  return undefined;
}
