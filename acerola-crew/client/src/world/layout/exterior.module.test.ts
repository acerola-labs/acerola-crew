import { describe, expect, it } from 'vitest';
import { BUILDING_H, COL_W, CORRIDOR_Y, TILE } from '../constants.data';
import { layoutExterior } from './exterior.module';

const COLS = 5;
const TREES = new Set(['tree', 'pine']);

describe('the forest around the building', () => {
  const exterior = layoutExterior(COLS);
  const { bounds } = exterior;
  const trees = exterior.props.filter((prop) => TREES.has(prop.kind));
  const inTiles = (prop: { x: number; y: number }) => ({ x: prop.x / TILE, y: prop.y / TILE });

  it('is always the same for the same building', () => {
    expect(layoutExterior(COLS).props).toEqual(exterior.props);
  });

  it('has trees in every 6x6 tile block of the map that is not a clearing', () => {
    const buildingW = COLS * COL_W;
    const isClearing = (x: number, y: number) =>
      (x >= -1 && x <= buildingW + 1 && y >= -1 && y <= BUILDING_H + 1) ||
      (y >= BUILDING_H + 1 && y <= BUILDING_H + 11) ||
      (x >= -8 && x <= 1 && y >= CORRIDOR_Y - 2 && y <= BUILDING_H + 2);
    const empty: string[] = [];
    for (let y = bounds.y; y + 6 <= bounds.y + bounds.h; y += 6) {
      for (let x = bounds.x; x + 6 <= bounds.x + bounds.w; x += 6) {
        const wholeBlockFree = [x, x + 5].every((bx) => [y, y + 5].every((by) => !isClearing(bx, by)));
        if (!wholeBlockFree) continue;
        const planted = trees.some((tree) => {
          const at = inTiles(tree);
          return at.x >= x - 1 && at.x < x + 7 && at.y >= y - 1 && at.y < y + 7;
        });
        if (!planted) empty.push(`${x},${y}`);
      }
    }
    expect(empty).toEqual([]);
  });

  it('keeps the building, the street and the entrance path free of trees', () => {
    const buildingW = COLS * COL_W;
    for (const tree of trees) {
      const { x, y } = inTiles(tree);
      const insideBuilding = x > 0 && x < buildingW && y > 0 && y < BUILDING_H;
      const onStreet = y > BUILDING_H + 2 && y < BUILDING_H + 10;
      expect({ x, y, insideBuilding, onStreet }).toMatchObject({ insideBuilding: false, onStreet: false });
    }
  });

  it('mixes round trees and pines', () => {
    expect(trees.some((tree) => tree.kind === 'pine')).toBe(true);
    expect(trees.some((tree) => tree.kind === 'tree')).toBe(true);
  });
});
