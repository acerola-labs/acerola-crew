// Geometry of the building: mapping of slots, columns and rectangles. Pure and testable.
import { BUILDING_H, COL_W, coreCols, CORRIDOR_H, CORRIDOR_Y, NORTH_Y, ROOM_H, SOUTH_Y, TILE } from '../constants.data';
import type { TileRect } from './types.type';

/** Which side of the corridor a room is on. */
export type Side = 'north' | 'south';

/** Rows (in tiles) where the rooms of each side start. */
const SIDE_TOP: Record<Side, number> = { north: NORTH_Y, south: SOUTH_Y };

/** Building column (0 = core A) occupied by a project room slot. */
export function slotColumn(slot: number): number {
  return coreCols() + Math.floor(Math.max(0, slot) / 2);
}

/** Even slot = north of the corridor; odd = south. */
export function slotSide(slot: number): Side {
  return Math.max(0, slot) % 2 === 0 ? 'north' : 'south';
}

/** Rectangle (tiles) of a room in a column/side. */
export function cellRect(col: number, side: Side): TileRect {
  return { x: col * COL_W, y: SIDE_TOP[side], w: COL_W, h: ROOM_H };
}

/** Rectangle (tiles) of the room in a slot. */
export function slotRect(slot: number): TileRect {
  return cellRect(slotColumn(slot), slotSide(slot));
}

/** Slot matching a project column/side (inverse of slotColumn/slotSide). */
export function slotAt(col: number, side: Side): number {
  return (col - coreCols()) * 2 + (side === 'north' ? 0 : 1);
}

/** Total building columns for a set of slots in use (minimum: 1 project column). */
export function columnsFor(slots: Iterable<number>): number {
  let lastColumn = 0;
  for (const slot of slots) lastColumn = Math.max(lastColumn, Math.floor(Math.max(0, slot) / 2));
  return coreCols() + lastColumn + 1;
}

/** Rectangle (tiles) of the corridor across a building with `cols` columns. */
export function corridorRect(cols: number): TileRect {
  return { x: 0, y: CORRIDOR_Y, w: cols * COL_W, h: CORRIDOR_H };
}

/** Rectangle (tiles) of the whole building with `cols` columns. */
export function buildingRect(cols: number): TileRect {
  return { x: 0, y: 0, w: cols * COL_W, h: BUILDING_H };
}

/** A tile rectangle converted to world px. */
export function rectPx(rect: TileRect): TileRect {
  return { x: rect.x * TILE, y: rect.y * TILE, w: rect.w * TILE, h: rect.h * TILE };
}

/** Whether the tile (tileX, tileY) lies inside the rectangle. */
export function inRect(rect: TileRect, tileX: number, tileY: number): boolean {
  return tileX >= rect.x && tileY >= rect.y && tileX < rect.x + rect.w && tileY < rect.y + rect.h;
}
