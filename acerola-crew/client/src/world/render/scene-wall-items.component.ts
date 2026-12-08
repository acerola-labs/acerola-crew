// Wall items of an area: building the per-frame records and painting the fixed ones into the cached wall layer.
import { hash32 } from '../../../../shared/hash.util';
import type { ArtModule, FurnitureKind } from '../../art/api.type';
import type { WallArtAsset, WorldAssets } from '../assets.util';
import type { WallItemPlacement } from '../layout/types.type';
import { drawRawPainting, drawWallArtAsset, pickWallArt } from './scene-wall-art.component';
import { wallItemOrigin, wallSprites } from './scene-sprites.component';
import type { WallVis } from './scene-types.type';

/** Wall items redrawn every frame (the rest goes into the cache). */
const DYNAMIC_WALL: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>([
  'window',
  'clock',
  'whiteboard',
  'tv',
  'elevator',
  'light_switch',
  'sign',
  'mirror',
]);

/** Width in tiles of the place of a painting (wide or normal) or poster. */
function wallArtTiles(vis: WallVis): number {
  if (vis.kind === 'poster') return 1;
  return vis.variant === 'wide' ? 4 : 2;
}

/** AI art for a painting or poster item (null for other kinds or when nothing fits). */
function wallArtFor(vis: WallVis, assets: WorldAssets | null): WallArtAsset | null {
  if (vis.kind !== 'painting' && vis.kind !== 'poster') return null;
  return pickWallArt({ assets, kind: vis.kind, tiles: wallArtTiles(vis), variant: vis.variant, seed: vis.seed });
}

/** The per-frame record of a wall item placement. */
export function toWallVis(placement: WallItemPlacement, areaId: string): WallVis {
  const { id, kind, variant, cx, baseY, order } = placement;
  return { id, kind, variant, seed: hash32(id), cx, baseY, on: placement.on, order, areaId };
}

/** True for the wall items redrawn every frame (windows, clocks, screens...). */
export function isDynamicWallItem(kind: FurnitureKind): boolean {
  return DYNAMIC_WALL.has(kind);
}

/** Paints a fixed wall item into the cached wall layer: AI art when there is some, otherwise the procedural sprite. */
export function paintFixedWallItem(ctx: CanvasRenderingContext2D, art: ArtModule, vis: WallVis, assets: WorldAssets | null): void {
  const asset = wallArtFor(vis, assets);
  if (asset && vis.on === 'face' && drawWallArtAsset(ctx, vis, asset)) return;
  const sprites = wallSprites(art, vis.kind, vis.variant === 'wide' ? undefined : vis.variant, 0, vis.seed);
  if (!sprites) return;
  const origin = wallItemOrigin(vis, sprites.base);
  ctx.drawImage(sprites.base.canvas, origin.x, origin.y);
  if (asset && vis.kind === 'painting') drawRawPainting(ctx, sprites.base, origin, asset);
}
