// Pieces shared by the core rooms: side walls, glass partitions, benches, bistro tables, sofa set and beanbags.
import type { WallStyle } from '../../../art/api.type';
import { TILE } from '../../constants.data';
import type { AreaBuilder } from '../builder.module';
import { CORE_ROOM_H, CORE_ROOM_W, SOUTH_WALL_ROW, WALL_INSET } from './core.data';

const GLASS_PARTITION_ORDER = 0.15;
const SOFA_SEATS = 3;
const SOFA_ROW = 6;
const SOFA_TABLE_ROW = 4;
const BEANBAG_ROW = 9;
const BEANBAG_COLORS = ['red', 'blue', 'yellow'] as const;

/** The two side walls of a room (west and east caps). */
export function addSideCaps(builder: AreaBuilder, wall: WallStyle): void {
  builder.cap({ lx: 0, ly: 0, w: WALL_INSET, h: CORE_ROOM_H }, wall);
  builder.cap({ lx: CORE_ROOM_W - WALL_INSET, ly: 0, w: WALL_INSET, h: CORE_ROOM_H }, wall);
}

/** Glass partitions along the open south side, at the given local columns (the room is open to the corridor). */
export function addGlassPartitions(builder: AreaBuilder, columns: readonly number[]): void {
  for (const column of columns) builder.furn('glass_partition', column, SOUTH_WALL_ROW, { variant: 'h', order: GLASS_PARTITION_ORDER });
}

/** A two-seat bench at local (x, y), facing down. */
export function addBench(builder: AreaBuilder, x: number, y: number): void {
  const bench = builder.furn('bench', x, y, { order: 0.5 });
  for (let i = 0; i < 2; i++) builder.seat('bench', x + i, y, { furniture: 'bench', dir: 'down', noFurniture: true, furnitureId: bench });
}

/** A bistro table at (x, y) with a chair on each side; `index` staggers the drawing order of consecutive tables. */
export function addBistroTable(builder: AreaBuilder, x: number, y: number, index: number): void {
  builder.furn('cafe_table', x, y, { order: 0.7 + index * 0.03 });
  builder.seat('cafe_seat', x - 1, y, { furniture: 'cafe_chair', dir: 'right', variant: 'right', order: 0.72 + index * 0.03 });
  builder.seat('cafe_seat', x + 1, y, { furniture: 'cafe_chair', dir: 'left', variant: 'left', order: 0.73 + index * 0.03 });
}

/** Sofa with its back to the camera, facing the TV, plus the coffee table (with a blocked corner) and two armchairs. */
export function addSofaSet(builder: AreaBuilder, x: number): void {
  const sofa = builder.furn('sofa', x, SOFA_ROW, { variant: 'up', order: 0.5 });
  for (let i = 0; i < SOFA_SEATS; i++) {
    builder.seat('sofa', x + i, SOFA_ROW, { furniture: 'sofa', dir: 'up', variant: 'up', noFurniture: true, furnitureId: sofa });
  }
  builder.furn('coffee_table', x, SOFA_TABLE_ROW, { dx: TILE / 2, order: 0.45 });
  builder.block(x + 2, SOFA_TABLE_ROW, 1, 1);
  builder.seat('armchair', x - 1, SOFA_TABLE_ROW, { furniture: 'armchair', dir: 'right', variant: 'right', order: 0.55 });
  builder.seat('armchair', x + 3, SOFA_TABLE_ROW, { furniture: 'armchair', dir: 'left', variant: 'left', order: 0.56 });
}

/** Three beanbags in a row, starting at local column `x`, two tiles apart. */
export function addBeanbags(builder: AreaBuilder, x: number): void {
  BEANBAG_COLORS.forEach((color, i) => {
    builder.seat('beanbag', x + i * 2, BEANBAG_ROW, { furniture: 'beanbag', dir: 'down', variant: color, order: 0.6 + i * 0.02 });
  });
}
