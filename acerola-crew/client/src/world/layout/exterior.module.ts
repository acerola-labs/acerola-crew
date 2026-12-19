// Exterior area: grass, trees, sidewalk and street; patio/garden in the slots without a room.
import { mulberry32 } from '../../../../shared/hash.util';
import { BUILDING_H, COL_W, coreCols, CORRIDOR_Y, EXT_EAST, EXT_NORTH, EXT_SOUTH, EXT_WEST, TILE } from '../constants.data';
import { slotAt } from './geometry.util';
import type { ExteriorProp, FloorPatch, TileRect } from './types.type';

export { EXTERIOR_WALL, slotShell, type SlotShell } from './slot-shell.module';

/** Everything drawn outside the building: floors, props and the street lanes. */
export interface ExteriorLayout {
  /** Limits of the drawn area (tiles). */
  bounds: TileRect;
  floors: FloorPatch[];
  props: ExteriorProp[];
  /** Street lanes (y in px) and direction (+1 = east, -1 = west). */
  lanes: { y: number; dir: 1 | -1 }[];
  /** Top of the street (px), where the dashed lane lines start. */
  streetY: number;
  streetH: number;
}

/** Tiles between one tree of the forest and the next, on average: close enough that the crowns touch and nothing but the clearings shows. */
const FOREST_SPACING = 2.4;
/** How far, in tiles, a forest tree strays from its grid point (as a fraction of the jitter, centered on zero). */
const FOREST_JITTER = 1.4;
/** Chance that a forest tree is a pine. */
const FOREST_PINE_CHANCE = 0.3;
/** Chance that a bush grows next to a forest tree. */
const FOREST_BUSH_CHANCE = 0.3;
/** Range of the random seeds drawn for props. */
const RANDOM_SEED_RANGE = 1e9;
/** Rows below the building where the near sidewalk starts. */
const NEAR_SIDEWALK_ROW = 2;
/** Rows below the building where the street starts, and how many rows it has. */
const STREET_ROW = 4;
const STREET_ROWS = 5;
/** Rows below the building where the far sidewalk starts. */
const FAR_SIDEWALK_ROW = 9;
/** How many rows each sidewalk has. */
const SIDEWALK_ROWS = 2;
/** Columns of the entrance path in front of the reception, west of the building. */
const ENTRANCE_PATH_COLUMNS = 3;
/** Rows of the entrance path (before it turns toward the sidewalk). */
const ENTRANCE_PATH_ROWS = 5;
/** Share of the street height where each lane runs, and the direction it flows. */
const STREET_LANES = [
  { share: 0.36, dir: 1 },
  { share: 0.86, dir: -1 },
] as const;
/** Spacing, in tiles, of the lamp posts on the sidewalk. */
const LAMP_SPACING = 10;
/** Local columns of a project slot that the garden path crosses: the hedge opens there when the slot is empty. */
const GARDEN_GATE_COLUMNS: readonly number[] = [6, 8];

/** World px of a number of tiles. */
function tiles(count: number): number {
  return count * TILE;
}

/** A random seed for a prop. */
function randomSeed(rng: () => number): number {
  return Math.floor(rng() * RANDOM_SEED_RANGE);
}

/** Whether a tile must stay free of forest: the building with its gardens, the street and its sidewalks, and the entrance path. */
function isClearing(tileX: number, tileY: number, buildingW: number): boolean {
  const inBuilding = tileX >= -1 && tileX <= buildingW + 1 && tileY >= -1 && tileY <= BUILDING_H + 1;
  const inStreet = tileY >= BUILDING_H + 1 && tileY <= BUILDING_H + 11;
  const inEntrance = tileX >= -8 && tileX <= 1 && tileY >= CORRIDOR_Y - 2 && tileY <= BUILDING_H + 2;
  return inBuilding || inStreet || inEntrance;
}

/**
 * Plants the forest: trees (some pines) on a jittered grid over the whole map, with a bush now and then between them, everywhere
 * except the clearings. Deterministic: the same building always grows the same forest.
 */
function fillWithForest(props: ExteriorProp[], bounds: TileRect, buildingW: number, rng: () => number): void {
  for (let tileY = bounds.y; tileY < bounds.y + bounds.h; tileY += FOREST_SPACING) {
    // Every other row is shifted half a step so the trees do not line up in columns.
    const shift = Math.round((tileY - bounds.y) / FOREST_SPACING) % 2 ? FOREST_SPACING / 2 : 0;
    for (let tileX = bounds.x + shift; tileX < bounds.x + bounds.w; tileX += FOREST_SPACING) {
      const x = tileX + (rng() - 0.5) * FOREST_JITTER;
      const y = tileY + (rng() - 0.5) * FOREST_JITTER;
      if (isClearing(Math.round(x), Math.round(y), buildingW)) continue;
      props.push({
        kind: rng() < FOREST_PINE_CHANCE ? 'pine' : 'tree',
        x: Math.round(tiles(x)),
        y: Math.round(tiles(y)),
        seed: randomSeed(rng),
      });
      if (rng() < FOREST_BUSH_CHANCE)
        props.push({ kind: 'bush', x: Math.round(tiles(x + 1.2)), y: Math.round(tiles(y + 0.6)), seed: randomSeed(rng) });
    }
  }
}

/** Grass over the whole map, the sidewalks and the street along the south, and the stone path to the entrance. */
function exteriorFloors(bounds: TileRect): FloorPatch[] {
  const left = tiles(bounds.x);
  const width = tiles(bounds.w);
  const strip = (kind: 'sidewalk' | 'street', row: number, rows: number, seed: number): FloorPatch => ({
    kind,
    x: left,
    y: tiles(BUILDING_H + row),
    w: width,
    h: tiles(rows),
    seed,
  });
  return [
    { kind: 'grass', x: left, y: tiles(bounds.y), w: width, h: tiles(bounds.h), seed: 11 },
    strip('sidewalk', NEAR_SIDEWALK_ROW, SIDEWALK_ROWS, 12),
    strip('street', STREET_ROW, STREET_ROWS, 13),
    strip('sidewalk', FAR_SIDEWALK_ROW, SIDEWALK_ROWS, 14),
    // Stone path from the reception to the sidewalk.
    {
      kind: 'sidewalk',
      x: tiles(-ENTRANCE_PATH_COLUMNS),
      y: tiles(CORRIDOR_Y),
      w: tiles(ENTRANCE_PATH_COLUMNS),
      h: tiles(ENTRANCE_PATH_ROWS),
      seed: 15,
    },
    {
      kind: 'sidewalk',
      x: tiles(-ENTRANCE_PATH_COLUMNS),
      y: tiles(CORRIDOR_Y + ENTRANCE_PATH_ROWS),
      w: tiles(2),
      h: tiles(BUILDING_H + NEAR_SIDEWALK_ROW - CORRIDOR_Y - ENTRANCE_PATH_ROWS),
      seed: 16,
    },
  ];
}

/** A row of trees (with some bushes) along the north edge, spaced irregularly. */
function addNorthTrees(props: ExteriorProp[], bounds: TileRect, rng: () => number): void {
  for (let x = bounds.x + 1; x < bounds.x + bounds.w - 1; x += 4 + Math.floor(rng() * 3)) {
    props.push({
      kind: rng() < 0.25 ? 'pine' : 'tree',
      x: tiles(x) + Math.floor(rng() * 8),
      y: tiles(-3) - Math.floor(rng() * 20),
      seed: randomSeed(rng),
    });
    if (rng() < 0.6) props.push({ kind: 'bush', x: tiles(x + 2), y: tiles(-1) - 2, seed: randomSeed(rng) });
  }
}

/**
 * Hedge and flowers along the south facade. In front of each project slot, the stretch of the garden path only has a hedge when
 * there is a room there.
 */
function addFacadeHedge(props: ExteriorProp[], buildingW: number): void {
  for (let x = 0; x < buildingW; x += 2) {
    const col = Math.floor(x / COL_W);
    const localX = x - col * COL_W;
    const gate = col >= coreCols() && GARDEN_GATE_COLUMNS.includes(localX) ? slotAt(col, 'south') : undefined;
    props.push({
      kind: (x / 2) % 3 === 1 ? 'flowers' : 'hedge',
      x: tiles(x) + TILE,
      y: tiles(BUILDING_H + 1) + 10,
      seed: x * 7 + 3,
      whenRoom: gate,
    });
  }
}

/** Lamp posts along the sidewalk. */
function addLampPosts(props: ExteriorProp[], bounds: TileRect): void {
  for (let x = bounds.x + 4; x < bounds.x + bounds.w; x += LAMP_SPACING) {
    props.push({ kind: 'lamp', x: tiles(x), y: tiles(BUILDING_H + 3) + 6, seed: x });
  }
}

/** The street lanes: where each runs and which way the traffic flows. */
function streetLanes(streetY: number, streetH: number): ExteriorLayout['lanes'] {
  return STREET_LANES.map((lane) => ({ y: streetY + Math.round(streetH * lane.share), dir: lane.dir }));
}

/** Everything outside the building for a building with `cols` columns. */
export function layoutExterior(cols: number): ExteriorLayout {
  const buildingW = cols * COL_W;
  const bounds: TileRect = { x: -EXT_WEST, y: -EXT_NORTH, w: buildingW + EXT_WEST + EXT_EAST, h: BUILDING_H + EXT_NORTH + EXT_SOUTH };
  const props: ExteriorProp[] = [];
  const rng = mulberry32(0xc0de + cols);

  addNorthTrees(props, bounds, rng);
  addFacadeHedge(props, buildingW);
  addLampPosts(props, bounds);
  fillWithForest(props, bounds, buildingW, rng);
  props.push({ kind: 'bench', x: tiles(-4), y: tiles(CORRIDOR_Y + 3) + 6, seed: 1 });
  // Totem with the brand at the main entrance (west).
  props.push({ kind: 'totem', x: tiles(-3) + 6, y: tiles(CORRIDOR_Y + 1), seed: 2 });

  const streetY = tiles(BUILDING_H + STREET_ROW);
  const streetH = tiles(STREET_ROWS);
  return { bounds, floors: exteriorFloors(bounds), props, lanes: streetLanes(streetY, streetH), streetY, streetH };
}
