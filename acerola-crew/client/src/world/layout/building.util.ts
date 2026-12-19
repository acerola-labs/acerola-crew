// Building assembly: core + corridor + project rooms -> walkability grid and spots.
import { FURNITURE } from '../../art/api.type';
import type { CoreLayout } from '../api.module';
import { BUILDING_H, COL_W, getCoreLayout } from '../constants.data';
import { BLOCKED, FREE, SEAT, WalkGrid } from '../path/grid.module';
import { furnitureBlocks, furnitureIsSeat } from './builder.module';
import { layoutBreakRoom, layoutCafe, layoutLounge, layoutReception, layoutRestroom } from './core/core.module';
import { layoutCorridor } from './corridor.module';
import { buildingRect } from './geometry.util';
import type { AreaLayout, FurniturePlacement, SpotDef, TileRect } from './types.type';

/** The whole building: its size, core areas, corridor, project rooms, walkability grid and every spot. */
export interface BuildingLayout {
  cols: number;
  rect: TileRect;
  core: AreaLayout[];
  corridor: AreaLayout;
  rooms: AreaLayout[];
  grid: WalkGrid;
  spots: SpotDef[];
}

/** The areas that make up the core of each core format. */
const CORE_BUILDERS: Record<CoreLayout, readonly (() => AreaLayout)[]> = {
  compact: [layoutReception, layoutBreakRoom],
  full: [layoutReception, layoutRestroom, layoutCafe, layoutLounge],
};

const coreCache = new Map<CoreLayout, AreaLayout[]>();

/** Fixed areas of the core (computed once per format). */
export function coreAreas(): AreaLayout[] {
  const layout = getCoreLayout();
  let areas = coreCache.get(layout);
  if (!areas) {
    areas = CORE_BUILDERS[layout].map((build) => build());
    coreCache.set(layout, areas);
  }
  return areas;
}

/** Marks the seat tiles under a furniture footprint, keeping the blocked ones. */
function paintSeat(grid: WalkGrid, furniture: FurniturePlacement, footprint: { w: number; h: number }): void {
  for (let y = furniture.ty; y < furniture.ty + footprint.h; y++) {
    for (let x = furniture.tx; x < furniture.tx + footprint.w; x++) if (grid.get(x, y) === FREE) grid.set(x, y, SEAT);
  }
}

/** Marks on the grid what one floor furniture item does to the tiles it stands on. */
function paintFurniture(grid: WalkGrid, furniture: FurniturePlacement): void {
  const def = FURNITURE[furniture.kind];
  if (def.mount !== 'floor') return;
  const { w, h } = def.footprint;
  if (furnitureBlocks(furniture.kind)) grid.fill(furniture.tx, furniture.ty, w, h, BLOCKED);
  else if (furnitureIsSeat(furniture.kind)) paintSeat(grid, furniture, def.footprint);
}

/** Marks on the grid the walkable cells of an area, its blockages and its seats. */
export function paintArea(grid: WalkGrid, area: AreaLayout): void {
  for (const rect of area.walkable) grid.fill(rect.x, rect.y, rect.w, rect.h, FREE);
  for (const rect of area.blocked ?? []) grid.fill(rect.x, rect.y, rect.w, rect.h, BLOCKED);
  for (const furniture of area.furniture) paintFurniture(grid, furniture);
}

/** Walkability grid of a building with `cols` columns, painted from its areas in order. */
export function buildWalkGrid(cols: number, areas: readonly AreaLayout[], version = 0): WalkGrid {
  const grid = new WalkGrid(cols * COL_W, BUILDING_H, version);
  for (const area of areas) paintArea(grid, area);
  return grid;
}

/** Puts the core, the corridor and the given project rooms together into a building. */
export function assembleBuilding(cols: number, rooms: readonly AreaLayout[], version = 0): BuildingLayout {
  const core = coreAreas();
  const corridor = layoutCorridor(cols);
  const all = [...core, corridor, ...rooms];
  const grid = buildWalkGrid(cols, all, version);
  const spots = all.flatMap((area) => area.spots);
  return { cols, rect: buildingRect(cols), core, corridor, rooms: [...rooms], grid, spots };
}
