// Re-laying out the building: width, grid and spots follow the rooms that are present, and the characters' plans follow the grid.
import { COL_W, TILE } from '../constants.data';
import { assembleBuilding } from '../layout/building.util';
import { columnsFor } from '../layout/geometry.util';
import type { Character } from './character.module';
import type { RoomState } from './room-state.module';
import { pendingSteps } from './sim-math.util';
import { interrupt } from './sim-plan.module';
import type { Sim } from './sim.module';

/** Radius (tiles) searched for a walkable tile near a goal that stopped existing. */
const GOAL_RESCUE_RADIUS = 4;

/** How many columns the building gets: it only shrinks when nobody is in the strip that would vanish (or when forced). */
function decideColumns(sim: Sim, present: RoomState[], force: boolean): number {
  const wanted = columnsFor(present.map((room) => room.slot));
  const current = sim.building.cols;
  sim.shrinkPending = false;
  if (wanted >= current || force) return wanted;
  const limit = wanted * COL_W * TILE;
  if (![...sim.chars.values()].some((character) => !character.gone && character.x >= limit - TILE)) return wanted;
  sim.shrinkPending = true;
  return current;
}

/** Forgets the spots that disappeared with the old layout. */
function dropLostSpots(sim: Sim, lost: { owner: string }[]): void {
  for (const { owner } of lost) {
    const character = sim.chars.get(owner);
    if (!character) continue;
    if (character.homeSpot && !sim.spots.get(character.homeSpot)) character.homeSpot = null;
    character.tempSpots = character.tempSpots.filter((id) => sim.spots.get(id));
  }
}

/**
 * Drops the cached paths of the steps in progress (they are recomputed from the current tile); a goal that stopped
 * existing (the building shrank and took the hallway water cooler, the room was dismantled) invalidates the plan:
 * without this the step would find no path and teleport the character out of the building.
 */
function hasStaleGoal(sim: Sim, character: Character): boolean {
  let stale = false;
  for (const step of pendingSteps(character)) {
    if (step.t !== 'go') continue;
    step.path = undefined;
    if (!sim.building.grid.nearestWalkable(step.tx, step.ty, GOAL_RESCUE_RADIUS)) stale = true;
  }
  return stale;
}

/** Fixes one character after the grid changed: its spot, its plan and its tile. */
function adaptToGrid(sim: Sim, character: Character): void {
  if (character.atSpot && !sim.spots.get(character.atSpot)) {
    character.atSpot = null;
    character.seated = false;
    character.sortY = null;
  }
  if (hasStaleGoal(sim, character)) interrupt(sim, character);
  const grid = sim.building.grid;
  if (!grid.walkable(character.tx, character.ty) && !character.atSpot && !character.inside) {
    const nearest = grid.nearestWalkable(character.tx, character.ty);
    if (nearest) {
      character.tx = nearest.x;
      character.ty = nearest.y;
    }
  }
}

/** Recomputes the building (width, grid, spots) from the rooms that are present. */
export function relayout(sim: Sim, force = false): void {
  const present = [...sim.rooms.values()].filter((room) => room.present);
  const cols = decideColumns(sim, present, force);
  const building = assembleBuilding(
    cols,
    present.map((room) => room.layout),
    sim.layoutVersion + 1,
  );
  sim.building = building;
  sim.layoutVersion++;
  sim.finder.setGrid(building.grid);
  dropLostSpots(sim, sim.spots.setSpots(building.spots));
  for (const character of sim.chars.values()) adaptToGrid(sim, character);
}
