// Visual representation of the areas: static caches (floor, walls, fixed wall items) and the furniture/dynamic item lists
// ready to draw each frame. The pieces live in the scene-*.ts modules; this file assembles an area and re-exports them.
import { FURNITURE, TILE, type ArtModule } from '../../art/api.type';
import { hash32 } from '../../../../shared/hash.util';
import type { AreaLayout, FurniturePlacement } from '../layout/types.type';
import type { RoomState } from '../sim/room-state.module';
import type { WorldAssets } from '../assets.util';
import type { SeasonalTheme } from '../api.module';
import { buildFloorLayer, buildWallLayer } from './scene-shell.component';
import type { AreaVis, FurnVis } from './scene-types.type';

export { paintShell, WALL_MARGIN } from './scene-shell.component';
export { furnitureSprites, opaqueBounds, wallItemOrigin, wallSprites } from './scene-sprites.component';
export { toWallVis } from './scene-wall-items.component';
export type { AreaVis, FurnVis, WallVis } from './scene-types.type';

/** The per-frame record of a furniture placement in `layout`. */
function toFurnVis(placement: FurniturePlacement, layout: AreaLayout): FurnVis {
  const def = FURNITURE[placement.kind];
  return {
    id: placement.id,
    kind: placement.kind,
    variant: placement.variant,
    seed: hash32(placement.id),
    ax: (placement.tx + def.footprint.w / 2) * TILE + (placement.dx ?? 0),
    ay: (placement.ty + def.footprint.h) * TILE + (placement.dy ?? 0),
    order: placement.order,
    areaId: layout.id,
    seatSpot: layout.spots.find((spot) => spot.deskId === placement.id)?.id,
    states: [],
  };
}

/** Builds the visual of an area: cached floor and wall layers plus the furniture and dynamic wall item lists. */
// quality-allow: positional signature called by renderer.component.ts (converted separately)
export function buildAreaVis(
  art: ArtModule,
  layout: AreaLayout,
  room: RoomState | undefined,
  assets: WorldAssets | null,
  theme: SeasonalTheme = 'none',
): AreaVis {
  const rect = layout.rect;
  const bounds = { x: rect.x * TILE, y: rect.y * TILE, w: rect.w * TILE, h: rect.h * TILE };
  const floor = buildFloorLayer(art, layout, bounds, theme);
  const { walls, wallItems, sign } = buildWallLayer(art, layout, bounds, { assets, theme });
  const furniture = layout.furniture.map((placement) => toFurnVis(placement, layout));
  return { id: layout.id, layout, room, px: bounds, floor, walls, furniture, wallItems, sign, version: room?.version ?? 0 };
}
