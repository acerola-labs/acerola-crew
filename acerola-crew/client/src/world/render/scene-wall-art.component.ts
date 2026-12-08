// AI-generated wall art (paintings and posters): choosing the asset for a spot and drawing it over the procedural item.
import type { Sprite } from '../../art/api.type';
import type { WallArtAsset, WorldAssets } from '../assets.util';
import { opaqueBounds } from './scene-sprites.component';
import type { WallVis } from './scene-types.type';

/** Top (px above the baseboard) of paintings and posters on the wall face (just below the cap). */
const WALL_ART_TOP = 28;
/** Margin (px) kept around the art inside a procedural frame when the frame has no art rectangle. */
const FRAME_MARGIN = 2;
/** Smallest art rectangle (px, per side) worth drawing a painting into. */
const MIN_ART_SIDE = 2;

/** What picks a piece of wall art: the kind of item, the width of its place, its procedural variant and a seed. */
export interface WallArtRequest {
  assets: WorldAssets | null;
  kind: 'painting' | 'poster';
  /** Width of the place in tiles (paintings: 2 or 4; posters: 1). */
  tiles: number;
  variant: string | undefined;
  seed: number;
}

/**
 * AI art for a painting/poster: only of the size of the place (2-tile frames never get the wide paintings); posters prefer
 * the same variant as the procedural one. Pure.
 */
export function pickWallArt(request: WallArtRequest): WallArtAsset | null {
  const { assets, kind, tiles, variant, seed } = request;
  if (!assets) return null;
  let pool = assets.wallArt.filter((art) => art.kind === kind && art.tiles === tiles);
  if (kind === 'poster' && variant) {
    const same = pool.filter((art) => art.variant === variant);
    if (same.length) pool = same;
  }
  if (!pool.length) return null;
  return pool[(seed >>> 0) % pool.length];
}

/**
 * Draws the ready-made art (with its own frame/outline) in place of the procedural item, at native size and whole pixels.
 * Returns false when the asset has no ready version (a painting without a frame).
 */
export function drawWallArtAsset(ctx: CanvasRenderingContext2D, item: WallVis, asset: WallArtAsset): boolean {
  const img = asset.framed ?? (asset.kind === 'poster' ? asset : null);
  if (!img) return false;
  const x = Math.round(item.cx - img.w / 2);
  const y = item.baseY - WALL_ART_TOP;
  // soft shadow on the wall (right and bottom), like the procedural items
  ctx.fillStyle = 'rgba(30,34,52,0.16)';
  ctx.fillRect(x + img.w, y + 1, 1, img.h);
  ctx.fillRect(x + 1, y + img.h, img.w, 1);
  ctx.drawImage(img.img, x, y);
  return true;
}

/** Where the art goes inside a procedural frame: the sprite's art rectangle, or its opaque bounds inset by the margin. */
function artRect(sprite: Sprite): { x: number; y: number; w: number; h: number } {
  const declared = sprite.rects?.art;
  if (declared) return declared;
  const bounds = opaqueBounds(sprite.canvas);
  return { x: bounds.x + FRAME_MARGIN, y: bounds.y + FRAME_MARGIN, w: bounds.w - 2 * FRAME_MARGIN, h: bounds.h - 2 * FRAME_MARGIN };
}

/** A frameless painting: its central crop at native size inside the procedural frame. */
export function drawRawPainting(
  ctx: CanvasRenderingContext2D,
  sprite: Sprite,
  origin: { x: number; y: number },
  asset: WallArtAsset,
): void {
  const rect = artRect(sprite);
  if (rect.w <= MIN_ART_SIDE || rect.h <= MIN_ART_SIDE) return;
  const cropW = Math.min(asset.w, rect.w);
  const cropH = Math.min(asset.h, rect.h);
  const cropX = Math.floor((asset.w - cropW) / 2);
  const cropY = Math.floor((asset.h - cropH) / 2);
  const destX = origin.x + rect.x + Math.floor((rect.w - cropW) / 2);
  const destY = origin.y + rect.y + Math.floor((rect.h - cropH) / 2);
  ctx.drawImage(asset.img, cropX, cropY, cropW, cropH, destX, destY, cropW, cropH);
}
