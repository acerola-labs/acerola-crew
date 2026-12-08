// Walking: finding a path on the building grid and following it, frame by frame.
import { FOOT_DX, FOOT_DY, RUN_SPEED, TILE, WALK_SPEED } from '../constants.data';
import { dirOf, type Character } from './character.module';
import type { TilePos } from './sim-math.util';
import type { StepContext } from './sim-step.type';
import type { Sim } from './sim.module';
import type { Step } from './steps.type';

/** A `go` step. */
type GoStep = Extract<Step, { t: 'go' }>;

/** A point the character is walking toward; `onPath` is false for the final fine position. */
interface Waypoint {
  x: number;
  y: number;
  onPath: boolean;
}

/** How far (tiles) the goal is searched for a walkable tile when it is blocked, and the same around the start. */
const GOAL_SEARCH_RADIUS = 4;
const START_SEARCH_RADIUS = 6;
/** Movement budget below which the character is considered to have stopped (px). */
const MIN_BUDGET = 0.0001;
/** Distance (px) below which the facing is not updated (already there). */
const FACING_EPSILON = 0.001;

/**
 * Finds a path from one tile to another into `out` (flat x,y pairs). A blocked goal is moved to the nearest walkable tile;
 * a start that is boxed in is moved too, and the first tile is prepended.
 */
export function findPath(sim: Sim, from: TilePos, destination: TilePos, out: number[]): boolean {
  const grid = sim.building.grid;
  let goal = destination;
  if (!grid.walkable(goal.x, goal.y)) {
    const near = grid.nearestWalkable(goal.x, goal.y, GOAL_SEARCH_RADIUS);
    if (!near) return false;
    goal = near;
  }
  if (sim.finder.find(from.x, from.y, goal.x, goal.y, out)) return true;
  const start = grid.nearestWalkable(from.x, from.y, START_SEARCH_RADIUS);
  if (start && (start.x !== from.x || start.y !== from.y) && sim.finder.find(start.x, start.y, goal.x, goal.y, out)) {
    out.unshift(start.x, start.y);
    return true;
  }
  return false;
}

/** The path of the step, computed on first use; with no path (should not happen) the character is teleported to the goal. */
function ensurePath(sim: Sim, character: Character, step: GoStep): number[] {
  if (step.path) return step.path;
  step.path = [];
  step.i = 0;
  if (!findPath(sim, { x: character.tx, y: character.ty }, { x: step.tx, y: step.ty }, step.path)) {
    character.placeAtTile(step.tx, step.ty);
    step.path.length = 0;
  }
  return step.path;
}

/** The next point to walk to: the next tile of the path, then the fine position (if any); null when there is nothing left. */
function nextWaypoint(character: Character, step: GoStep, path: number[]): Waypoint | null {
  const index = step.i ?? 0;
  if (index < path.length) {
    character.tx = path[index];
    character.ty = path[index + 1];
    return { x: character.tx * TILE + FOOT_DX, y: character.ty * TILE + FOOT_DY, onPath: true };
  }
  if (step.fx !== undefined && step.fy !== undefined && !step.fine) return { x: step.fx, y: step.fy, onPath: false };
  return null;
}

/** Moves toward the waypoint with the given movement budget (px) and returns what is left of it. */
function moveToward(character: Character, step: GoStep, target: Waypoint, budget: number): number {
  const dx = target.x - character.x;
  const dy = target.y - character.y;
  const distance = Math.hypot(dx, dy);
  if (distance > FACING_EPSILON) character.dir = dirOf(dx, dy, character.dir);
  if (distance <= budget) {
    character.x = target.x;
    character.y = target.y;
    if (target.onPath) step.i = (step.i ?? 0) + 2;
    else step.fine = true;
    return budget - distance;
  }
  character.x += (dx / distance) * budget;
  character.y += (dy / distance) * budget;
  return 0;
}

/** Walks along the path with the frame's movement budget (px); true when the character moved at all. */
function walkAlong(character: Character, step: GoStep, path: number[], frameBudget: number): boolean {
  let budget = frameBudget;
  let moved = false;
  while (budget > MIN_BUDGET) {
    const target = nextWaypoint(character, step, path);
    if (!target) break;
    budget = moveToward(character, step, target, budget);
    moved = true;
  }
  return moved;
}

/** Has the character reached the end of the path and, when there is one, the fine position? */
function hasArrived(step: GoStep, path: number[]): boolean {
  if ((step.i ?? 0) < path.length) return false;
  return step.fx === undefined || !!step.fine;
}

/** Runs a `go` step for one frame; true when the character arrived. */
export function stepGo(ctx: StepContext, step: GoStep): boolean {
  const { sim, character, delta } = ctx;
  const path = ensurePath(sim, character, step);
  const speed = step.run ? RUN_SPEED : WALK_SPEED;
  const moved = walkAlong(character, step, path, speed * character.speedK * delta);
  const held = step.held ?? 'none';
  if (hasArrived(step, path)) {
    if (step.dir) character.dir = step.dir;
    character.setPose('stand', held);
    return true;
  }
  if (moved) character.setPose(step.run ? 'run' : 'walk', held);
  return false;
}
