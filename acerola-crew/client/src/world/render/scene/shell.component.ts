// Static layers of an area: the floor (with rugs) and the walls (with their fixed items), painted once into canvases; also
// the shell painter used for the building base layer.
import { TILE, type ArtModule } from '../../../art/api.type';
import type { SeasonalTheme } from '../../api.module';
import type { WorldAssets } from '../../assets.util';
import type { AreaLayout, FloorPatch, WallSegment } from '../../layout/types.type';
import { createAreaCanvas } from './canvas.util';
import { decorateSeasonalRug, decorateSeasonalWall, seasonalRugColor, seasonalWallStyle } from '../seasonal/seasonal.component';
import { isDynamicWallItem, paintFixedWallItem, toWallVis } from './wall-items.component';
import type { Box, WallVis } from './types.type';

/** Margin above the area in the wall cache (items that go past the top of the face). */
export const WALL_MARGIN = 16;

/** Fill of a floor patch the art fails to draw. */
const AREA_FLOOR_FALLBACK = '#d9dde2';
/** Fill of a building shell floor the art fails to draw (grass). */
const SHELL_FLOOR_FALLBACK = '#9fc77f';
/** Share of the room color mixed into the floor tint (a hint of color). */
const FLOOR_TINT_STRENGTH = 0.1;
/** Drawing order of the wall segments: face first, then south, then caps. */
const WALL_ORDER: Record<WallSegment['kind'], number> = { face: 0, south: 1, cap: 2 };

type SegmentOf<K extends WallSegment['kind']> = Extract<WallSegment, { kind: K }>;

/** The `{ doorways }` option of the face/south wall painters (undefined when the segment has none). */
function doorwayOptions(segment: {
  doorways?: SegmentOf<'face'>['doorways'];
}): { doorways: NonNullable<SegmentOf<'face'>['doorways']> } | undefined {
  return segment.doorways ? { doorways: segment.doorways } : undefined;
}

/** Painter of each wall segment kind. */
const WALL_PAINTERS: { [K in WallSegment['kind']]: (art: ArtModule, ctx: CanvasRenderingContext2D, segment: SegmentOf<K>) => void } = {
  face: (art, ctx, wall) => art.drawWallFace(ctx, wall.x, wall.y, wall.w, wall.style, doorwayOptions(wall)),
  south: (art, ctx, wall) => art.drawSouthWall(ctx, wall.x, wall.y, wall.w, wall.style, doorwayOptions(wall)),
  cap: (art, ctx, wall) => art.drawWallTop(ctx, wall.x, wall.y, wall.w, wall.h, wall.style),
};

/** Height of the flat fill used when the art fails to draw a wall segment. */
const WALL_FALLBACK_HEIGHT: { [K in WallSegment['kind']]: (segment: SegmentOf<K>) => number } = {
  face: () => 2 * TILE,
  south: () => TILE,
  cap: (wall) => wall.h,
};

/** Draws a wall segment, falling back to a flat fill when the art fails. */
function drawWallSegment(art: ArtModule, ctx: CanvasRenderingContext2D, segment: WallSegment): void {
  try {
    WALL_PAINTERS[segment.kind](art, ctx, segment as never);
  } catch {
    ctx.fillStyle = segment.style.base;
    ctx.fillRect(segment.x, segment.y, segment.w, WALL_FALLBACK_HEIGHT[segment.kind](segment as never));
  }
}

/** Draws a floor patch, falling back to a flat fill of `fallback` when the art fails. */
function drawFloorPatch(art: ArtModule, ctx: CanvasRenderingContext2D, patch: FloorPatch, fallback: string): void {
  try {
    art.drawFloor(ctx, patch.kind, patch.x, patch.y, patch.w, patch.h, { seed: patch.seed, tint: patch.tint, tint2: patch.tint2 });
  } catch {
    ctx.fillStyle = fallback;
    ctx.fillRect(patch.x, patch.y, patch.w, patch.h);
  }
}

/** Light room tone over the floor (multiply: keeps veins and grout). */
function tintFloor(ctx: CanvasRenderingContext2D, area: Box, color: string): void {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return;
  const value = parseInt(match[1], 16);
  // mixes 10% of the color with white: just a hint of color
  const channel = (component: number) => Math.round(255 + (component - 255) * FLOOR_TINT_STRENGTH);
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgb(${channel((value >> 16) & 255)},${channel((value >> 8) & 255)},${channel(value & 255)})`;
  ctx.fillRect(area.x, area.y, area.w, area.h);
  ctx.restore();
}

/** Draws the rugs of a layout over the floor, with the seasonal color and decoration. */
function drawRugs(art: ArtModule, ctx: CanvasRenderingContext2D, layout: AreaLayout, theme: SeasonalTheme): void {
  for (const rug of layout.rugs) {
    const color = seasonalRugColor(theme, rug.color);
    try {
      art.drawRug(ctx, rug.x, rug.y, rug.w, rug.h, color, rug.seed);
    } catch {
      ctx.fillStyle = color;
      ctx.fillRect(rug.x, rug.y, rug.w, rug.h);
    }
    decorateSeasonalRug(ctx, theme, rug);
  }
}

/** The cached floor layer of an area: patches, room tint and rugs. */
export function buildFloorLayer(art: ArtModule, layout: AreaLayout, area: Box, theme: SeasonalTheme): HTMLCanvasElement {
  const [floor, ctx] = createAreaCanvas(area.w, area.h);
  ctx.translate(-area.x, -area.y);
  for (const patch of layout.floors) drawFloorPatch(art, ctx, patch, AREA_FLOOR_FALLBACK);
  if (layout.floorTint) tintFloor(ctx, area, layout.floorTint);
  drawRugs(art, ctx, layout, theme);
  return floor;
}

/** The cached wall layer of an area plus the wall items that are redrawn every frame. */
export interface WallLayer {
  walls: HTMLCanvasElement;
  wallItems: WallVis[];
  sign?: WallVis;
}

/** Builds the cached wall layer: the wall segments and the fixed items; the dynamic items are only collected. */
export function buildWallLayer(
  art: ArtModule,
  layout: AreaLayout,
  area: Box,
  extras: { assets: WorldAssets | null; theme: SeasonalTheme },
): WallLayer {
  const { assets, theme } = extras;
  const [walls, ctx] = createAreaCanvas(area.w, area.h + WALL_MARGIN);
  ctx.translate(-area.x, -area.y + WALL_MARGIN);
  const ordered = [...layout.walls].sort((left, right) => WALL_ORDER[left.kind] - WALL_ORDER[right.kind]);
  for (const segment of ordered) drawWallSegment(art, ctx, { ...segment, style: seasonalWallStyle(theme, segment.style) });
  for (const segment of layout.walls) decorateSeasonalWall(ctx, theme, segment);
  const wallItems: WallVis[] = [];
  let sign: WallVis | undefined;
  for (const placement of layout.wallItems) {
    const vis = toWallVis(placement, layout.id);
    if (!isDynamicWallItem(placement.kind)) paintFixedWallItem(ctx, art, vis, assets);
    else if (placement.kind === 'sign') sign = vis;
    else wallItems.push(vis);
  }
  return { walls, wallItems, sign };
}

/** Paints floors and walls of a set of patches/segments into an already transformed context (base layer). */
export function paintShell(art: ArtModule, ctx: CanvasRenderingContext2D, floors: AreaLayout['floors'], walls: WallSegment[]): void {
  for (const patch of floors) drawFloorPatch(art, ctx, patch, SHELL_FLOOR_FALLBACK);
  for (const segment of walls) drawWallSegment(art, ctx, segment);
}
