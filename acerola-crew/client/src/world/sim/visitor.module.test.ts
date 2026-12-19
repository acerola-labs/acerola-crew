import { describe, expect, it } from 'vitest';
import { TILE } from '../constants.data';
import { BLOCKED, FREE, SEAT, WalkGrid } from '../path/grid.module';
import { canStand, NO_INTENT, stepFree, tileAt } from './visitor.module';

/** A 6x6 grid, all free, with a wall column at x = 3 and a seat at (1, 1). */
function room(): WalkGrid {
  const grid = new WalkGrid(6, 6);
  grid.fill(0, 0, 6, 6, FREE);
  for (let y = 0; y < 6; y++) grid.set(3, y, BLOCKED);
  grid.set(1, 1, SEAT);
  return grid;
}

const CENTER = TILE / 2;

describe('visitor: free movement', () => {
  it('maps world px to tiles', () => {
    expect(tileAt(TILE * 2 + 1, TILE * 3 + 5)).toEqual({ x: 2, y: 3 });
  });

  it('cannot stand on walls or seats, can stand on free floor', () => {
    const grid = room();
    expect(canStand(grid, TILE * 2 + CENTER, TILE * 2 + CENTER)).toBe(true);
    expect(canStand(grid, TILE * 3 + CENTER, TILE * 2 + CENTER)).toBe(false);
    expect(canStand(grid, TILE + CENTER, TILE + CENTER)).toBe(false);
  });

  it('stays put with no intent', () => {
    const start = { x: TILE * 2 + CENTER, y: TILE * 2 + CENTER, dir: 'down' as const };
    expect(stepFree(room(), start, NO_INTENT, 5)).toEqual({ ...start, moved: false });
  });

  it('walks the requested distance and faces the direction', () => {
    const start = { x: TILE + CENTER, y: TILE * 4 + CENTER, dir: 'down' as const };
    const result = stepFree(room(), start, { dx: 1, dy: 0, run: false }, 3);
    expect(result).toEqual({ x: start.x + 3, y: start.y, dir: 'right', moved: true });
  });

  it('normalizes diagonals', () => {
    const start = { x: TILE + CENTER, y: TILE * 4 + CENTER, dir: 'down' as const };
    const result = stepFree(room(), start, { dx: 1, dy: -1, run: false }, 4);
    expect(result.x).toBeCloseTo(start.x + 4 * Math.SQRT1_2);
    expect(result.y).toBeCloseTo(start.y - 4 * Math.SQRT1_2);
  });

  it('slides along a wall: the blocked axis does not move, the free one does', () => {
    const start = { x: TILE * 3 - 5, y: TILE * 2 + CENTER, dir: 'right' as const };
    const result = stepFree(room(), start, { dx: 1, dy: 1, run: false }, 4);
    expect(result.x).toBe(start.x);
    expect(result.y).toBeGreaterThan(start.y);
    expect(result.moved).toBe(true);
  });

  it('reports no movement when boxed in', () => {
    const start = { x: TILE * 3 - 5, y: TILE * 2 + CENTER, dir: 'right' as const };
    expect(stepFree(room(), start, { dx: 1, dy: 0, run: false }, 4).moved).toBe(false);
  });
});
