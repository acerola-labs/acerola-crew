// The corridor that crosses the building from west to east, with water coolers, benches and plants.
import { COL_W, coreCols, CORRIDOR_H, CORRIDOR_Y } from '../constants.data';
import { AreaBuilder } from './builder.module';
import type { AreaLayout } from './types.type';

/** Id of the corridor area. */
export const CORRIDOR_ID = 'core:corredor';

const TALL_PLANTS = ['ficus', 'palm', 'monstera', 'bonsai'] as const;
const SMALL_PLANTS = ['fern', 'succulent', 'flower'] as const;
/** Runner rugs: a single color family (a discreet grey-blue) with a slight variation of tone. */
const RUNNER_COLORS = ['#8b9bb0', '#8597ab', '#909fb3'] as const;

const FLOOR_SEED = 501;
const RUNNER_SEED_BASE = 502;
const GLASS_ORDER = 0.1;
const DECOR_ORDER = 0.5;
/** Runner rug geometry, in local tiles: centered across the corridor, one stretch per column. */
const RUNNER_Y = 1.95;
const RUNNER_HEIGHT = 1.1;
const RUNNER_MARGIN = 2;
/** Local row of the plants that stand in the middle of the corridor. */
const MID_ROW = 4;

/** Glass facades at both ends of the corridor (main entrance to the west). */
function addGlassFacades(builder: AreaBuilder, width: number): void {
  for (let row = 0; row < CORRIDOR_H; row++) {
    const variant = row === 0 || row === CORRIDOR_H - 1 ? 'end' : 'v';
    builder.furn('glass_partition', 0, row, { variant, order: GLASS_ORDER });
    builder.furn('glass_partition', width - 1, row, { variant, order: GLASS_ORDER });
  }
}

/** A two-seat waiting bench against the north wall, starting at local column `benchX`. */
function addBench(builder: AreaBuilder, benchX: number): void {
  const bench = builder.furn('bench', benchX, 0, { order: DECOR_ORDER });
  for (let i = 0; i < 2; i++)
    builder.seat('bench', benchX + i, 0, { furniture: 'bench', dir: 'down', noFurniture: true, furnitureId: bench });
}

/** Decoration of the first column: the main entrance. */
function decorateEntrance(builder: AreaBuilder, x: number): void {
  builder.furn('plant_tall', x + 2, MID_ROW, { variant: 'palm', order: DECOR_ORDER });
  builder.furn('plant_small', x + 13, MID_ROW, { variant: 'flower', order: DECOR_ORDER });
}

/** Decoration of the other core columns: a bench and a tall plant. */
function decorateCoreColumn(builder: AreaBuilder, x: number): void {
  addBench(builder, x + 2);
  builder.furn('plant_tall', x + 13, 0, { variant: 'monstera', order: DECOR_ORDER });
}

/** Decoration of a project column: they alternate a water cooler (even) and a waiting bench (odd). */
function decorateProjectColumn(builder: AreaBuilder, x: number, projectIndex: number): void {
  if (projectIndex % 2 === 1) {
    addBench(builder, x + 11);
    builder.furn('plant_tall', x + 13, 0, { variant: TALL_PLANTS[projectIndex % TALL_PLANTS.length], order: DECOR_ORDER });
    builder.furn('plant_small', x + 12, MID_ROW, { variant: SMALL_PLANTS[(projectIndex + 1) % SMALL_PLANTS.length], order: DECOR_ORDER });
    return;
  }
  builder.furn('water_cooler', x + 3, 0, { order: DECOR_ORDER });
  builder.spot('water', x + 3, 1, { dir: 'up', dy: -3 });
  builder.furn('plant_small', x + 4, 0, { variant: SMALL_PLANTS[projectIndex % SMALL_PLANTS.length], order: DECOR_ORDER });
}

/** Decoration that depends on the kind of column: entrance, rest of the core, or project. */
function decorateColumn(builder: AreaBuilder, column: number): void {
  const x = column * COL_W;
  const coreColumns = coreCols();
  if (column === 0) decorateEntrance(builder, x);
  else if (column < coreColumns) decorateCoreColumn(builder, x);
  else decorateProjectColumn(builder, x, column - coreColumns);
}

/** The runner rug of a column and the conversation spots in the middle of the corridor. */
function addColumnFurnishing(builder: AreaBuilder, column: number): void {
  const x = column * COL_W;
  const runner = { lx: x + RUNNER_MARGIN, ly: RUNNER_Y, w: COL_W - 2 * RUNNER_MARGIN, h: RUNNER_HEIGHT };
  builder.rug(runner, RUNNER_COLORS[column % RUNNER_COLORS.length], RUNNER_SEED_BASE + column);
  const group = `talk:corredor:${column}`;
  builder.spot('talk', x + 5, 2, { dir: 'right', group, dx: -1 });
  builder.spot('talk', x + 6, 2, { dir: 'left', group, dx: 1 });
}

/** Builds the corridor for a building of `cols` columns. */
export function layoutCorridor(cols: number): AreaLayout {
  const width = cols * COL_W;
  const builder = new AreaBuilder(CORRIDOR_ID, 'corridor', { x: 0, y: CORRIDOR_Y, w: width, h: CORRIDOR_H });
  builder.floor('concrete', { lx: 0, ly: 0, w: width, h: CORRIDOR_H }, FLOOR_SEED);
  addGlassFacades(builder, width);
  builder.walk(1, 0, width - 2, CORRIDOR_H);
  for (let column = 0; column < cols; column++) {
    decorateColumn(builder, column);
    // A tall plant where the room walls meet (every other column).
    const isLast = column === cols - 1;
    if (!isLast && column % 2 === 1) {
      builder.furn('plant_tall', column * COL_W + 15, MID_ROW, {
        variant: TALL_PLANTS[(column + 1) % TALL_PLANTS.length],
        order: DECOR_ORDER,
      });
    }
    addColumnFurnishing(builder, column);
  }
  return builder.build();
}
