// Shell of a project slot: the exterior wall that closes the corridor and the garden/patio shown while the slot has no room.
import type { WallStyle } from '../../art/api.type';
import { mulberry32 } from '../../../../shared/hash.util';
import { BUILDING_H, COL_W, CORRIDOR_Y, SOUTH_Y, TILE } from '../constants.data';
import { cellRect, slotColumn, slotSide } from './geometry.util';
import type { ExteriorProp, FloorPatch, TileRect, WallItemPlacement, WallSegment } from './types.type';

/** Style of the exterior brick walls. */
export const EXTERIOR_WALL: WallStyle = { base: '#cfc8bd', trim: '#8a8174', pattern: 'brick', exterior: true };

/** Corridor closing and patio of a slot without a room. */
export interface SlotShell {
  slot: number;
  rect: TileRect;
  walls: WallSegment[];
  windows: WallItemPlacement[];
  floors: FloorPatch[];
  props: ExteriorProp[];
}

/** Everything the two shell builders share: where the slot is, what has been produced so far and the random source. */
interface ShellContext extends SlotShell {
  /** Left edge of the slot, in world px. */
  leftPx: number;
  lastColumn: boolean;
  rng: () => number;
}

/** A prop of the shell; the slot it belongs to is added by the context. */
interface ShellProp {
  kind: ExteriorProp['kind'];
  x: number;
  y: number;
  seed: number;
}

/** Width of a slot, in world px. */
const SLOT_WIDTH_PX = COL_W * TILE;
/** Half a tile, in px: the thickness of the wall end caps. */
const HALF_TILE = TILE / 2;
/** Columns (local tiles) of the windows of the north facade and of the flower beds under them. */
const NORTH_WINDOW_COLUMNS = [3, 8, 13];
/** Columns (local tiles) of the flower beds of the south garden. */
const SOUTH_FLOWER_COLUMNS = [3, 13];
/** Stone border of the deck, in px, around the wooden floor. */
const DECK_BORDER = 4;
/** Range of the random seeds drawn for props. */
const RANDOM_SEED_RANGE = 1e9;
/** Chance that the tree at the far side of the garden is a pine. */
const PINE_CHANCE = 0.5;
/** How many rows tall the north facade is, counting up from the corridor. */
const FACADE_ROWS_ABOVE_CORRIDOR = 2;

/** World px of a number of tiles. */
function tiles(count: number): number {
  return count * TILE;
}

/** Adds a prop that belongs to the slot of the shell. */
function addProp(context: ShellContext, prop: ShellProp): void {
  context.props.push({ ...prop, slot: context.slot });
}

/** A new random seed for a prop. */
function randomSeed(context: ShellContext): number {
  return Math.floor(context.rng() * RANDOM_SEED_RANGE);
}

/** A tree at the garden edge: a pine or a regular tree, half of the time each. */
function pineOrTree(context: ShellContext): ExteriorProp['kind'] {
  return context.rng() < PINE_CHANCE ? 'pine' : 'tree';
}

/** Wooden deck with a stone border; `deck` is in local tiles. */
function addDeck(context: ShellContext, deck: TileRect): void {
  const { slot, rect, leftPx, floors } = context;
  const left = leftPx + tiles(deck.x);
  const top = tiles(rect.y + deck.y);
  floors.push({ kind: 'sidewalk', x: left, y: top, w: tiles(deck.w), h: tiles(deck.h), seed: slot + 7 });
  floors.push({
    kind: 'wood',
    x: left + DECK_BORDER,
    y: top + DECK_BORDER,
    w: tiles(deck.w) - 2 * DECK_BORDER,
    h: tiles(deck.h) - 2 * DECK_BORDER,
    seed: slot + 8,
  });
}

/** Facade with windows closing the corridor (rows 10-11), a path from the lawn to the deck and flower beds under the windows. */
function buildNorthShell(context: ShellContext): void {
  const { slot, rect, leftPx, walls, windows, floors } = context;
  const facadeY = tiles(CORRIDOR_Y - FACADE_ROWS_ABOVE_CORRIDOR);
  walls.push({ kind: 'face', x: leftPx, y: facadeY, w: SLOT_WIDTH_PX, style: EXTERIOR_WALL });
  NORTH_WINDOW_COLUMNS.forEach((column, index) =>
    windows.push({
      id: `shell:${slot}:janela${index}`,
      kind: 'window',
      cx: leftPx + tiles(column),
      baseY: tiles(CORRIDOR_Y),
      on: 'face',
      order: 0,
    }),
  );
  if (context.lastColumn)
    walls.push({ kind: 'cap', x: leftPx + SLOT_WIDTH_PX - HALF_TILE, y: facadeY, w: HALF_TILE, h: tiles(2), style: EXTERIOR_WALL });
  floors.push({ kind: 'sidewalk', x: leftPx + tiles(7), y: tiles(rect.y), w: tiles(2), h: tiles(3), seed: slot });
  addDeck(context, { x: 3, y: 3, w: 10, h: 5 });
  addNorthProps(context);
}

/** Parasols, bushes, flowers and trees of the north patio. */
function addNorthProps(context: ShellContext): void {
  const { slot, rect, leftPx } = context;
  addProp(context, { kind: 'parasol', x: leftPx + tiles(5.5), y: tiles(rect.y + 6) + 4, seed: randomSeed(context) });
  addProp(context, { kind: 'parasol', x: leftPx + tiles(10.5), y: tiles(rect.y + 6) + 4, seed: randomSeed(context) });
  addProp(context, { kind: 'bush', x: leftPx + tiles(3.5), y: tiles(rect.y + 3) + 6, seed: randomSeed(context) });
  addProp(context, { kind: 'bush', x: leftPx + tiles(12.5), y: tiles(rect.y + 3) + 6, seed: randomSeed(context) });
  for (const column of NORTH_WINDOW_COLUMNS) {
    addProp(context, { kind: 'flowers', x: leftPx + tiles(column), y: tiles(rect.y + 9) + 12, seed: slot * 3 + column });
  }
  addProp(context, { kind: 'tree', x: leftPx + tiles(1) + 4, y: tiles(rect.y + 3), seed: randomSeed(context) });
  addProp(context, { kind: pineOrTree(context), x: leftPx + tiles(15) - 4, y: tiles(rect.y + 3) + 6, seed: randomSeed(context) });
  addProp(context, { kind: 'bush', x: leftPx + tiles(1) + 8, y: tiles(rect.y + 8), seed: randomSeed(context) });
  addProp(context, { kind: 'bush', x: leftPx + tiles(15) - 8, y: tiles(rect.y + 8), seed: randomSeed(context) });
}

/** Low outer wall closing the corridor (row 17) and a garden below, connected to the street sidewalk. */
function buildSouthShell(context: ShellContext): void {
  const { slot, rect, leftPx, walls, floors } = context;
  walls.push({ kind: 'south', x: leftPx, y: tiles(SOUTH_Y), w: SLOT_WIDTH_PX, style: EXTERIOR_WALL });
  if (context.lastColumn)
    walls.push({ kind: 'cap', x: leftPx + SLOT_WIDTH_PX - HALF_TILE, y: tiles(SOUTH_Y), w: HALF_TILE, h: TILE, style: EXTERIOR_WALL });
  floors.push({ kind: 'sidewalk', x: leftPx + tiles(7), y: tiles(rect.y + 1), w: tiles(2), h: tiles(rect.h - 1), seed: slot });
  // The stretch between the facade and the sidewalk only exists while the slot is empty (the hedge closes it).
  addProp(context, { kind: 'paving', x: leftPx + tiles(7), y: tiles(BUILDING_H), seed: slot });
  addDeck(context, { x: 3, y: 3.5, w: 10, h: 5 });
  addSouthProps(context);
}

/** Parasols, bushes, flowers, benches, trees and a rock of the south garden. */
function addSouthProps(context: ShellContext): void {
  const { slot, rect, leftPx } = context;
  addProp(context, { kind: 'parasol', x: leftPx + tiles(5.5), y: tiles(rect.y + 6.5) + 4, seed: randomSeed(context) });
  addProp(context, { kind: 'parasol', x: leftPx + tiles(10.5), y: tiles(rect.y + 6.5) + 4, seed: randomSeed(context) });
  addProp(context, { kind: 'bush', x: leftPx + tiles(3.5), y: tiles(rect.y + 4) + 4, seed: randomSeed(context) });
  addProp(context, { kind: 'bush', x: leftPx + tiles(12.5), y: tiles(rect.y + 4) + 4, seed: randomSeed(context) });
  for (const column of SOUTH_FLOWER_COLUMNS) {
    addProp(context, { kind: 'flowers', x: leftPx + tiles(column), y: tiles(rect.y + 2), seed: slot * 3 + column });
  }
  addProp(context, { kind: 'bench', x: leftPx + tiles(4), y: tiles(rect.y + 10) + 6, seed: slot });
  addProp(context, { kind: 'bench', x: leftPx + tiles(12), y: tiles(rect.y + 10) + 6, seed: slot + 1 });
  addProp(context, { kind: 'tree', x: leftPx + tiles(1) + 6, y: tiles(rect.y + 11), seed: randomSeed(context) });
  addProp(context, { kind: pineOrTree(context), x: leftPx + tiles(15) - 6, y: tiles(rect.y + 11) + 4, seed: randomSeed(context) });
  addProp(context, { kind: 'rock', x: leftPx + tiles(14), y: tiles(rect.y + 2) + 4, seed: slot + 3 });
}

/** How to build the shell on each side of the corridor. */
const SHELL_BUILDERS: Record<'north' | 'south', (context: ShellContext) => void> = {
  north: buildNorthShell,
  south: buildSouthShell,
};

/** Outer wall + garden of an empty slot: wooden deck with tables and parasols, flower beds and a path. */
export function slotShell(slot: number, lastColumn: boolean): SlotShell {
  const side = slotSide(slot);
  const rect = cellRect(slotColumn(slot), side);
  const context: ShellContext = {
    slot,
    rect,
    walls: [],
    windows: [],
    floors: [],
    props: [],
    leftPx: tiles(rect.x),
    lastColumn,
    rng: mulberry32(0x9a7d + slot * 31),
  };
  SHELL_BUILDERS[side](context);
  const { walls, windows, floors, props } = context;
  return { slot, rect, walls, windows, floors, props };
}
