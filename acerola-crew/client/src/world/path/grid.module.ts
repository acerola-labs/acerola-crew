// Walkability grid of the building (1 cell per tile).
//   0 = blocked, 1 = free, 2 = free but avoided (seats: A* only goes through if it must).

/** Cell value: cannot be walked. */
export const BLOCKED = 0;
/** Cell value: free to walk. */
export const FREE = 1;
/** Cell value: walkable but avoided (a seat). */
export const SEAT = 2;

/** Default search radius (tiles) of `nearestWalkable`. */
const DEFAULT_SEARCH_RADIUS = 12;

/** Offsets of the four neighbors (right, left, down, up). */
const NEIGHBOR_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** A tile coordinate. */
interface Tile {
  x: number;
  y: number;
}

/** Grid of cells (blocked / free / seat) the path finder walks over. */
export class WalkGrid {
  readonly cells: Uint8Array;

  constructor(
    readonly w: number,
    readonly h: number,
    readonly version = 0,
  ) {
    this.cells = new Uint8Array(w * h);
  }

  /** Is the coordinate inside the grid? */
  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  /** Cell value at the coordinate (BLOCKED outside the grid). */
  get(x: number, y: number): number {
    return this.inside(x, y) ? this.cells[y * this.w + x] : BLOCKED;
  }

  /** Sets the cell value at the coordinate (ignored outside the grid). */
  set(x: number, y: number, value: number): void {
    if (this.inside(x, y)) this.cells[y * this.w + x] = value;
  }

  /** Can the cell be walked (anything but BLOCKED)? */
  walkable(x: number, y: number): boolean {
    return this.get(x, y) !== BLOCKED;
  }

  /** Fills a w x h rectangle starting at (x, y) with `value`. */
  // quality-allow: public signature used by layout/building.util.ts, outside this file
  fill(x: number, y: number, w: number, h: number, value: number): void {
    for (let cellY = y; cellY < y + h; cellY++) for (let cellX = x; cellX < x + w; cellX++) this.set(cellX, cellY, value);
  }

  /** The walkable tile on the ring at Chebyshev distance `radius` closest to (x, y), or null. */
  private closestOnRing(x: number, y: number, radius: number): Tile | null {
    let best: Tile | null = null;
    let bestDistance = Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius || !this.walkable(x + dx, y + dy)) continue;
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = { x: x + dx, y: y + dy };
        }
      }
    }
    return best;
  }

  /** Nearest walkable tile (ring search), or null. */
  nearestWalkable(x: number, y: number, maxRadius = DEFAULT_SEARCH_RADIUS): Tile | null {
    if (this.walkable(x, y)) return { x, y };
    for (let radius = 1; radius <= maxRadius; radius++) {
      const found = this.closestOnRing(x, y, radius);
      if (found) return found;
    }
    return null;
  }

  /** BFS: set of indices reachable from (x, y). */
  reachableFrom(x: number, y: number): Uint8Array {
    const seen = new Uint8Array(this.w * this.h);
    if (!this.walkable(x, y)) return seen;
    const queue = new Int32Array(this.w * this.h);
    let head = 0;
    let tail = 0;
    queue[tail++] = y * this.w + x;
    seen[y * this.w + x] = 1;
    while (head < tail) {
      const index = queue[head++];
      const cellX = index % this.w;
      const cellY = (index - cellX) / this.w;
      for (const [offsetX, offsetY] of NEIGHBOR_OFFSETS) {
        const nextX = cellX + offsetX;
        const nextY = cellY + offsetY;
        const nextIndex = nextY * this.w + nextX;
        if (!this.walkable(nextX, nextY) || seen[nextIndex]) continue;
        seen[nextIndex] = 1;
        queue[tail++] = nextIndex;
      }
    }
    return seen;
  }
}
