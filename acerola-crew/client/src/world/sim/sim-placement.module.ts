// Where characters stand: snapping to spots, the home desk, the overflow standing tiles, the lobby and the elevator choice.
import { RECEPTION_ID } from '../layout/core.module';
import type { SpotDef, SpotKind, TileRect } from '../layout/types.type';
import { BLOCKED, FREE, SEAT, type WalkGrid } from '../path/grid.module';
import { chooseSeat, idleSitMs, isLongIdle } from './behavior.module';
import type { Character } from './character.module';
import type { Elevator } from './elevator.module';
import type { RoomState } from './room-state.module';
import { INITIAL_LOUNGE_MIN_IDLE_MS, INITIAL_LOUNGE_SEATS, INITIAL_LOUNGE_SHARE, INITIAL_OUTING_DELAY_MS } from './sim-constants.data';
import { between, type TilePos } from './sim-math.util';
import { releaseTemp } from './sim-temp.module';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** The eight tiles around a target, in the order they are tried (straight ones first). */
const AROUND_OFFSETS = [
  [-1, 0],
  [1, 0],
  [0, 1],
  [0, -1],
  [-1, 1],
  [1, 1],
  [-1, -1],
  [1, -1],
] as const;
/** The four straight neighbors of a tile. */
const NEIGHBOR_OFFSETS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Penalties (in tiles of walking) of a tile beside someone: a seat, a busy tile and a diagonal. */
const SEAT_PENALTY = 20;
const BUSY_PENALTY = 40;
const DIAGONAL_PENALTY = 3;
/** Standing-tile scoring: bonus/penalties of the surroundings and the weight of distance and noise. */
const BACKED_BY_LONG_WALL = 2;
const BACKED_BY_SIDE_WALL = 1;
const SQUEEZED_PENALTY = 3;
const CROWD_PENALTY = 3;
const DISTANCE_WEIGHT = 0.05;
const NOISE_WEIGHT = 0.8;
/** Search window (tiles, relative to the room rectangle) for standing tiles. */
const STAND_ROWS = { from: 2, to: 10 };
const STAND_COLS = { from: 1, to: 14 };
/** Door exclusion zone (tiles) around the door center, horizontally and vertically. */
const DOOR_ZONE_X = 1.5;
const DOOR_ZONE_Y = 2;
/** Lobby tile search: attempts, the window inside the reception rectangle and the fallback offset. */
const LOBBY_ATTEMPTS = 20;
const LOBBY_COLS = { from: 2, count: 12 };
const LOBBY_ROWS = { from: 3, count: 7 };
const LOBBY_FALLBACK = { x: 6, y: 9 };
/** Vertical offset (px) of a character standing inside the elevator relative to the elevator spot. */
const INSIDE_LIFT = 6;
/** Chance an elevator tie is broken in favor of the later one. */
const ELEVATOR_TIE_CHANCE = 0.5;
/** Range of time (ms) an initial lounger stays seated. */
const INITIAL_REST_MS = { min: 4000, max: 14000 };

/** Puts a character exactly on a spot (position, facing, seat flags). */
export function snapTo(character: Character, spot: SpotDef): void {
  character.tx = spot.tx;
  character.ty = spot.ty;
  character.x = spot.x;
  character.y = spot.y;
  character.dir = spot.dir;
  character.atSpot = spot.id;
  character.seated = !!spot.seated;
  character.sortY = spot.sortY ?? null;
}

/** Reserves a desk (or stool/standing point) in the character's room. */
export function assignHome(sim: Sim, character: Character): void {
  if (character.homeSpot && sim.spots.get(character.homeSpot) && sim.spots.ownerOf(character.homeSpot) === character.id) return;
  character.homeSpot = null;
  const room = sim.rooms.get(character.roomId);
  if (!room || !room.present) return;
  const seat = chooseSeat(room.layout.spots, (id) => sim.spots.isFree(id, character.id), character.info.kind);
  if (seat && sim.spots.reserve(seat.id, character.id)) character.homeSpot = seat.id;
}

/** The least loaded elevator; ties are broken by a coin flip from the character's own rng. */
export function pickElevator(sim: Sim, character: Character): Elevator {
  let best = sim.elevators[0];
  for (const elevator of sim.elevators) {
    if (elevator.load < best.load || (elevator.load === best.load && character.rng() < ELEVATOR_TIE_CHANCE)) best = elevator;
  }
  return best;
}

/** Starts an arrival: the character is hidden inside the elevator until its turn in the arrival queue. */
export function beginElevatorArrival(character: Character, elevator: Elevator, spot: SpotDef, now: number): void {
  character.placeAtTile(spot.tx, spot.ty);
  character.x = spot.x;
  character.y = spot.y - INSIDE_LIFT;
  character.dir = 'down';
  character.alpha = 0;
  character.inside = true;
  character.arriving = true;
  character.hiddenUntil = elevator.reserveAppear(now);
}

/** A random free spot among the given kinds, or null. */
export function randomFree(sim: Sim, kinds: SpotKind[], character: Character): SpotDef | null {
  const candidates: SpotDef[] = [];
  for (const kind of kinds) for (const spot of sim.spots.ofKind(kind)) if (sim.spots.isFree(spot.id, character.id)) candidates.push(spot);
  if (!candidates.length) return null;
  return candidates[Math.floor(character.rng() * candidates.length)];
}

/** Is there a free seat left in the room for this character? */
export function hasFreeSeat(sim: Sim, room: RoomState, character: Character): boolean {
  return !!chooseSeat(room.layout.spots, (id) => sim.spots.isFree(id, character.id), character.info.kind);
}

/** Tiles (index y*w+x) where somebody is standing or is about to stand, except `first` and `second`. */
export function busyTiles(sim: Sim, first: string, second?: string): Set<number> {
  const width = sim.building.grid.w;
  const out = new Set<number>();
  for (const other of sim.chars.values()) {
    if (other.gone || other.id === first || other.id === second) continue;
    out.add(other.ty * width + other.tx);
    const goStep = other.step?.t === 'go' ? other.step : other.queue.find((step): step is Extract<Step, { t: 'go' }> => step.t === 'go');
    if (goStep) out.add(goStep.ty * width + goStep.tx);
    if (other.standTile) out.add(other.standTile.y * width + other.standTile.x);
  }
  return out;
}

/** Free tile for somebody to stand on (no seat, no spot and nobody else). */
export function overflowFree(sim: Sim, tile: TilePos, character: Character, busy = busyTiles(sim, character.id)): boolean {
  const grid = sim.building.grid;
  if (grid.get(tile.x, tile.y) !== FREE || busy.has(tile.y * grid.w + tile.x)) return false;
  for (const spot of sim.spots.all()) if (spot.tx === tile.x && spot.ty === tile.y) return false;
  return true;
}

/** Is the cell at an offset from `tile` solid (wall or furniture)? */
function solidAt(grid: WalkGrid, tile: TilePos, dx: number, dy: number): boolean {
  return grid.get(tile.x + dx, tile.y + dy) === BLOCKED;
}

/** Bonus for standing with the back to a wall or a piece of furniture. */
function backedScore(grid: WalkGrid, tile: TilePos): number {
  if (solidAt(grid, tile, 0, -1) || solidAt(grid, tile, 0, 1)) return BACKED_BY_LONG_WALL;
  if (solidAt(grid, tile, 1, 0) || solidAt(grid, tile, -1, 0)) return BACKED_BY_SIDE_WALL;
  return 0;
}

/** Penalty for being squeezed between two pieces of furniture. */
function squeezedPenalty(grid: WalkGrid, tile: TilePos): number {
  const horizontal = solidAt(grid, tile, 1, 0) && solidAt(grid, tile, -1, 0);
  const vertical = solidAt(grid, tile, 0, 1) && solidAt(grid, tile, 0, -1);
  return horizontal || vertical ? SQUEEZED_PENALTY : 0;
}

/** How many of the four neighbors of a tile are busy. */
function crowdAround(grid: WalkGrid, tile: TilePos, busy: Set<number>): number {
  let crowd = 0;
  for (const [dx, dy] of NEIGHBOR_OFFSETS) if (busy.has((tile.y + dy) * grid.w + tile.x + dx)) crowd++;
  return crowd;
}

/** Score of a standing tile: backed by a wall looks natural; squeezed between furniture or beside another person does not. */
function standingScore(sim: Sim, tile: TilePos, character: Character, busy: Set<number>): number {
  const grid = sim.building.grid;
  const distance = Math.abs(tile.x - character.tx) + Math.abs(tile.y - character.ty);
  return (
    backedScore(grid, tile) -
    squeezedPenalty(grid, tile) -
    crowdAround(grid, tile, busy) * CROWD_PENALTY -
    distance * DISTANCE_WEIGHT +
    character.rng() * NOISE_WEIGHT
  );
}

/** Is the tile in the zone right in front of the door (kept clear)? */
function inDoorZone(door: TileRect | undefined, tile: TilePos): boolean {
  if (!door) return false;
  return Math.abs(tile.x - (door.x + door.w / 2 - 0.5)) <= DOOR_ZONE_X && Math.abs(tile.y - (door.y + door.h / 2 - 0.5)) <= DOOR_ZONE_Y;
}

/** Best free tile of the room to work standing up: next to walls/furniture, away from the door. */
export function overflowTile(sim: Sim, character: Character, room: RoomState): TilePos | null {
  const rect = room.layout.rect;
  const busy = busyTiles(sim, character.id);
  let best: TilePos | null = null;
  let bestScore = -Infinity;
  for (let y = rect.y + STAND_ROWS.from; y <= rect.y + STAND_ROWS.to; y++) {
    for (let x = rect.x + STAND_COLS.from; x <= rect.x + STAND_COLS.to; x++) {
      if (!overflowFree(sim, { x, y }, character, busy) || inDoorZone(room.layout.door, { x, y })) continue;
      const score = standingScore(sim, { x, y }, character, busy);
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

/** A random walkable tile of the reception, for whoever waits for a room. */
export function lobbyTile(sim: Sim, character: Character): TilePos {
  const reception = sim.building.core.find((area) => area.id === RECEPTION_ID)!;
  const rect = reception.rect;
  for (let attempt = 0; attempt < LOBBY_ATTEMPTS; attempt++) {
    const x = rect.x + LOBBY_COLS.from + Math.floor(character.rng() * LOBBY_COLS.count);
    const y = rect.y + LOBBY_ROWS.from + Math.floor(character.rng() * LOBBY_ROWS.count);
    if (sim.building.grid.get(x, y) === FREE) return { x, y };
  }
  return { x: rect.x + LOBBY_FALLBACK.x, y: rect.y + LOBBY_FALLBACK.y };
}

/** Without a reserved desk: stand inside the own room (if it exists) or in the reception. */
export function placeOverflow(sim: Sim, character: Character): void {
  const room = sim.rooms.get(character.roomId);
  const tile = room && room.present ? overflowTile(sim, character, room) : null;
  character.standTile = tile;
  const spot = tile ?? lobbyTile(sim, character);
  character.placeAtTile(spot.x, spot.y);
}

/** Walkable tile beside someone (avoiding seats and busy tiles), the closest to whoever is coming. */
export function besideTile(sim: Sim, target: Character, from: Character): TilePos {
  const grid = sim.building.grid;
  const busy = busyTiles(sim, from.id, target.id);
  let best: TilePos | null = null;
  let bestCost = Infinity;
  for (const [dx, dy] of AROUND_OFFSETS) {
    const x = target.tx + dx;
    const y = target.ty + dy;
    const cell = grid.get(x, y);
    if (cell === BLOCKED) continue;
    const cost =
      Math.abs(x - from.tx) +
      Math.abs(y - from.ty) +
      (cell === SEAT ? SEAT_PENALTY : 0) +
      (busy.has(y * grid.w + x) ? BUSY_PENALTY : 0) +
      (dx && dy ? DIAGONAL_PENALTY : 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = { x, y };
    }
  }
  return best ?? grid.nearestWalkable(target.tx, target.ty) ?? { x: target.tx, y: target.ty };
}

/** Does a character start the initial load resting away from the desk? (Consumes the rng only when every other check holds.) */
function startsResting(character: Character, home: SpotDef | undefined, roomsSeated: Set<string>, now: number): boolean {
  if (character.mode !== 'idle' || !home || !roomsSeated.has(character.roomId)) return false;
  if (now - character.info.statusSince < INITIAL_LOUNGE_MIN_IDLE_MS) return false;
  if (isLongIdle(character.info.status, character.info.statusSince, now)) return false;
  return character.rng() < INITIAL_LOUNGE_SHARE;
}

/** Seats the character on a free lounge seat for a short rest; false when there is none. */
function restInLounge(sim: Sim, character: Character): boolean {
  const seat = randomFree(sim, INITIAL_LOUNGE_SEATS, character);
  if (!seat || !sim.spots.reserve(seat.id, character.id)) return false;
  character.tempSpots.push(seat.id);
  snapTo(character, seat);
  const held = seat.kind === 'cafe_seat' ? 'coffee' : 'none';
  character.queue.push(
    { t: 'act', pose: 'sit', held, ms: between(character.rng, INITIAL_REST_MS.min, INITIAL_REST_MS.max) },
    { t: 'exit' },
    { t: 'do', fn: () => releaseTemp(sim, character) },
  );
  return true;
}

/**
 * Initial load: everybody starts at the natural place (their own desk), with nobody "standing in the hallway". Only a
 * minority of the really idle ones (stopped for a while, not napping) shows up on a sofa/armchair/beanbag/cafe seat, never
 * on a hallway or bathroom bench and never emptying the room.
 */
export function placeInitial(sim: Sim, character: Character, now: number, roomsSeated: Set<string>): void {
  assignHome(sim, character);
  const home = sim.spots.get(character.homeSpot);
  // first outing only after a few seconds: the initial load shows everyone in place
  character.nextOutingAt = now + INITIAL_OUTING_DELAY_MS + idleSitMs(character.rng, sim.options().liveliness) * character.rng();
  if (startsResting(character, home, roomsSeated, now) && restInLounge(sim, character)) return;
  if (home) {
    snapTo(character, home);
    roomsSeated.add(character.roomId);
  } else placeOverflow(sim, character);
}
