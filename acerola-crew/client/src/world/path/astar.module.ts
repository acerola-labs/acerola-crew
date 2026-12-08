// 4-direction A* over the WalkGrid. Buffers are reused between searches (no allocation per call,
// except the output array supplied by the caller). Turns are penalized to produce natural
// "L"-shaped routes instead of staircases.
import { BLOCKED, SEAT, type WalkGrid } from './grid.module';

/** Cost of stepping on a seat cell that is not the goal (so routes avoid seats). */
const SEAT_COST = 6;
/** Extra cost of changing direction. */
const TURN_COST = 0.35;
/** Slight tie-break weight that favors nodes closer to the goal. */
const HEURISTIC_WEIGHT = 1.001;
/** Heap capacity per grid cell (each node may be pushed a few times). */
const HEAP_SLOTS_PER_CELL = 4;
/** Extra heap slots on top of the per-cell capacity. */
const HEAP_EXTRA_SLOTS = 8;
/** Largest generation stamp before the stamp buffers must be cleared. */
const MAX_GENERATION = 0xffffffff;
/** Direction marker of the start node (no incoming direction). */
const NO_DIRECTION = -1;
/** Marker of "no parent". */
const NO_PARENT = -1;
const DIR_X = [1, -1, 0, 0];
const DIR_Y = [0, 0, 1, -1];

/** A* path finder bound to a grid, with reusable buffers. */
export class PathFinder {
  private cost!: Float32Array;
  private score!: Float32Array;
  private from!: Int32Array;
  private dirIn!: Int8Array;
  private stamp!: Uint32Array;
  private closed!: Uint32Array;
  private heap!: Int32Array;
  private heapKey!: Float32Array;
  private heapSize = 0;
  private gen = 0;
  private grid!: WalkGrid;
  private goalIndex = 0;
  private goalX = 0;
  private goalY = 0;

  constructor(grid: WalkGrid) {
    this.setGrid(grid);
  }

  /** Binds the finder to a grid, reallocating the buffers only when the cell count changes. */
  setGrid(grid: WalkGrid): void {
    const cells = grid.w * grid.h;
    if (!this.cost || this.cost.length !== cells) {
      this.cost = new Float32Array(cells);
      this.score = new Float32Array(cells);
      this.from = new Int32Array(cells);
      this.dirIn = new Int8Array(cells);
      this.stamp = new Uint32Array(cells);
      this.closed = new Uint32Array(cells);
      this.heap = new Int32Array(cells * HEAP_SLOTS_PER_CELL + HEAP_EXTRA_SLOTS);
      this.heapKey = new Float32Array(cells * HEAP_SLOTS_PER_CELL + HEAP_EXTRA_SLOTS);
      this.gen = 0;
    }
    this.grid = grid;
  }

  /**
   * Path from (sx, sy) to (gx, gy). Fills `out` with pairs [x0, y0, x1, y1, ...] WITHOUT the start
   * point and WITH the destination. The start point may be blocked (e.g. a character on a seat).
   * Returns false when there is no path.
   */
  // quality-allow: public signature used by the simulation and the tests
  find(sx: number, sy: number, gx: number, gy: number, out: number[]): boolean {
    out.length = 0;
    const grid = this.grid;
    if (!grid.inside(sx, sy) || !grid.walkable(gx, gy)) return false;
    if (sx === gx && sy === gy) return true;
    const start = sy * grid.w + sx;
    this.beginSearch(start, gx, gy);
    while (this.heapSize > 0) {
      const current = this.pop();
      if (current === this.goalIndex) {
        this.reconstruct(current, start, out);
        return true;
      }
      if (this.closed[current] === this.gen) continue;
      this.closed[current] = this.gen;
      this.expand(current);
    }
    return false;
  }

  /** Starts a new generation and seeds the open set with the start node. */
  private beginSearch(start: number, goalTileX: number, goalTileY: number): void {
    if (++this.gen >= MAX_GENERATION) {
      this.stamp.fill(0);
      this.closed.fill(0);
      this.gen = 1;
    }
    const startX = start % this.grid.w;
    const startY = (start - startX) / this.grid.w;
    this.goalX = goalTileX;
    this.goalY = goalTileY;
    this.goalIndex = goalTileY * this.grid.w + goalTileX;
    this.heapSize = 0;
    this.stamp[start] = this.gen;
    this.cost[start] = 0;
    this.score[start] = Math.abs(startX - goalTileX) + Math.abs(startY - goalTileY);
    this.from[start] = NO_PARENT;
    this.dirIn[start] = NO_DIRECTION;
    this.push(start);
  }

  /** Relaxes the four neighbors of a node. */
  private expand(current: number): void {
    const width = this.grid.w;
    const cellX = current % width;
    const cellY = (current - cellX) / width;
    for (let direction = 0; direction < DIR_X.length; direction++) {
      const nextX = cellX + DIR_X[direction];
      const nextY = cellY + DIR_Y[direction];
      if (nextX < 0 || nextY < 0 || nextX >= width || nextY >= this.grid.h) continue;
      this.relax(current, nextY * width + nextX, direction);
    }
  }

  /** Step cost into a neighbor cell: seats are avoided (unless goal) and turns are penalized. */
  private stepCost(neighbor: number, cell: number, incoming: number, direction: number): number {
    let cost = cell === SEAT && neighbor !== this.goalIndex ? SEAT_COST : 1;
    if (incoming >= 0 && incoming !== direction) cost += TURN_COST;
    return cost;
  }

  /** Improves a neighbor's best known cost through `current`, pushing it onto the open set when better. */
  private relax(current: number, neighbor: number, direction: number): void {
    const cell = this.grid.cells[neighbor];
    if (cell === BLOCKED || this.closed[neighbor] === this.gen) return;
    const total = this.cost[current] + this.stepCost(neighbor, cell, this.dirIn[current], direction);
    if (this.stamp[neighbor] === this.gen && total >= this.cost[neighbor]) return;
    this.stamp[neighbor] = this.gen;
    this.cost[neighbor] = total;
    // slight tie-break in favor of nodes closer to the goal
    const width = this.grid.w;
    const neighborX = neighbor % width;
    const distance = Math.abs(neighborX - this.goalX) + Math.abs((neighbor - neighborX) / width - this.goalY);
    this.score[neighbor] = total + distance * HEURISTIC_WEIGHT;
    this.from[neighbor] = current;
    this.dirIn[neighbor] = direction;
    this.push(neighbor);
  }

  /** Writes the route from the goal back to (but excluding) the start into `out`, in walking order. */
  private reconstruct(goal: number, start: number, out: number[]): void {
    const width = this.grid.w;
    let steps = 0;
    for (let node = goal; node !== start && node >= 0; node = this.from[node]) steps++;
    out.length = steps * 2;
    let slot = steps - 1;
    for (let node = goal; node !== start && node >= 0; node = this.from[node]) {
      const nodeX = node % width;
      out[slot * 2] = nodeX;
      out[slot * 2 + 1] = (node - nodeX) / width;
      slot--;
    }
  }

  /** Doubles the heap buffers (should not happen: each node enters few times; kept for safety). */
  private growHeap(): void {
    const grownHeap = new Int32Array(this.heap.length * 2);
    grownHeap.set(this.heap);
    this.heap = grownHeap;
    const grownKeys = new Float32Array(this.heapKey.length * 2);
    grownKeys.set(this.heapKey);
    this.heapKey = grownKeys;
  }

  /** Pushes a node onto the binary min-heap, keyed by its score. */
  private push(node: number): void {
    if (this.heapSize >= this.heap.length) this.growHeap();
    const heap = this.heap;
    const keys = this.heapKey;
    const nodeKey = this.score[node];
    let position = this.heapSize++;
    while (position > 0) {
      const parent = (position - 1) >> 1;
      if (keys[parent] <= nodeKey) break;
      heap[position] = heap[parent];
      keys[position] = keys[parent];
      position = parent;
    }
    heap[position] = node;
    keys[position] = nodeKey;
  }

  /** Pops the node with the lowest score from the heap. */
  private pop(): number {
    const heap = this.heap;
    const keys = this.heapKey;
    const top = heap[0];
    const size = --this.heapSize;
    const last = heap[size];
    const lastKey = keys[size];
    let position = 0;
    while (true) {
      const left = position * 2 + 1;
      if (left >= size) break;
      const right = left + 1;
      const child = right < size && keys[right] < keys[left] ? right : left;
      if (keys[child] >= lastKey) break;
      heap[position] = heap[child];
      keys[position] = keys[child];
      position = child;
    }
    heap[position] = last;
    keys[position] = lastKey;
    return top;
  }
}
