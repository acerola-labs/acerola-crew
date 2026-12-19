import { TILE, type Doorway, type FloorKind, type Rect, type WallStyle } from './api.type';
import { toCanvas } from './canvas.util';
import { Cache } from './core/cache.module';
import { shade } from './core/color/color.module';
import { CHUNK_PX, floorChunk } from './surfaces/floor/floor.module';
import { renderRug } from './surfaces/rug.util';
import { WALL_CAP_H, WALL_FACE_H, capColor, southWallTile, wallFaceTile } from './surfaces/walls.module';

const tileCache = new Cache<HTMLCanvasElement>(2000);
const floorCache = new Cache<HTMLCanvasElement>(1500);
const rugCache = new Cache<HTMLCanvasElement>(512);

/** Per-tile variation and tint options of a floor area. */
export interface FloorOptions {
  seed: number;
  tint?: string;
  tint2?: string;
}

/** A floor area to draw: target context, kind of floor, world-pixel rectangle and options. */
export interface FloorRequest {
  ctx: CanvasRenderingContext2D;
  kind: FloorKind;
  area: Rect;
  opts: FloorOptions;
}

/** A horizontal wall stretch to draw, with optional openings where nothing is drawn. */
export interface WallRequest {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  w: number;
  style: WallStyle;
  doorways?: readonly Doorway[];
}

/** A rug to draw: position and size in world pixels, base color and the seed that varies its pattern. */
export interface RugRequest {
  ctx: CanvasRenderingContext2D;
  area: Rect;
  color: string;
  seed: number;
}

/** Hash of a tile position and a seed, used to pick per-tile variations. */
export function tileHash(seed: number, tileX: number, tileY: number): number {
  let hash = Math.imul(tileX | 0, 0x9e3779b1) ^ Math.imul(tileY | 0, 0x85ebca77) ^ Math.imul(seed | 0, 0xc2b2ae3d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x2c1b3c6d);
  hash ^= hash >>> 12;
  return hash >>> 0;
}

/** Draws the part of one cached floor chunk that overlaps the requested area. */
function drawFloorChunk(request: FloorRequest, chunkX: number, chunkY: number): void {
  const { ctx, kind, area, opts } = request;
  const key = `f|${kind}|${opts.seed}|${opts.tint ?? ''}|${opts.tint2 ?? ''}|${chunkX}|${chunkY}`;
  const chunk = floorCache.get(key, () => toCanvas(floorChunk(kind, chunkX, chunkY, opts)));
  const originX = chunkX * CHUNK_PX;
  const originY = chunkY * CHUNK_PX;
  const startX = Math.max(0, area.x - originX);
  const startY = Math.max(0, area.y - originY);
  const endX = Math.min(CHUNK_PX, area.x + area.w - originX);
  const endY = Math.min(CHUNK_PX, area.y + area.h - originY);
  if (endX <= startX || endY <= startY) return;
  ctx.drawImage(chunk, startX, startY, endX - startX, endY - startY, originX + startX, originY + startY, endX - startX, endY - startY);
}

/** Draws a floor area from 8x8-tile chunks aligned to the world grid, clipped to the requested area. */
export function drawFloorArea(request: FloorRequest): void {
  const { area } = request;
  const firstChunkX = Math.floor(area.x / CHUNK_PX);
  const firstChunkY = Math.floor(area.y / CHUNK_PX);
  const endChunkX = Math.ceil((area.x + area.w) / CHUNK_PX);
  const endChunkY = Math.ceil((area.y + area.h) / CHUNK_PX);
  for (let chunkY = firstChunkY; chunkY < endChunkY; chunkY++) {
    for (let chunkX = firstChunkX; chunkX < endChunkX; chunkX++) drawFloorChunk(request, chunkX, chunkY);
  }
}

/** Draws a decorative rug, rendering it once per size, color and seed. */
export function drawRugArea(request: RugRequest): void {
  const { ctx, area, color, seed } = request;
  const width = Math.max(4, Math.round(area.w));
  const height = Math.max(4, Math.round(area.h));
  const rug = rugCache.get(`${width}|${height}|${color}|${seed}`, () => toCanvas(renderRug(width, height, color, seed)));
  ctx.drawImage(rug, Math.round(area.x), Math.round(area.y));
}

function styleKey(style: WallStyle): string {
  return `${style.base}|${style.trim ?? ''}|${style.pattern ?? 'plain'}|${style.exterior ? 1 : 0}`;
}

/** Stretches [start, end) of a wall that are not inside any doorway. */
function solidSegments(x: number, w: number, doorways: readonly Doorway[] | undefined): [number, number][] {
  let segments: [number, number][] = [[x, x + w]];
  for (const doorway of doorways ?? []) {
    const next: [number, number][] = [];
    for (const [start, end] of segments) {
      const doorStart = doorway.x;
      const doorEnd = doorway.x + doorway.w;
      if (doorEnd <= start || doorStart >= end) {
        next.push([start, end]);
        continue;
      }
      if (doorStart > start) next.push([start, doorStart]);
      if (doorEnd < end) next.push([doorEnd, end]);
    }
    segments = next;
  }
  return segments;
}

interface TiledStrip {
  ctx: CanvasRenderingContext2D;
  fromX: number;
  toX: number;
  y: number;
  h: number;
  tileFor: (tileX: number) => HTMLCanvasElement;
}

/** Fills the horizontal range [fromX, toX) with wall tiles, cropping the first and last tile. */
function drawTiled(strip: TiledStrip): void {
  const { ctx, fromX, toX, y, h, tileFor } = strip;
  for (let tileX = Math.floor(fromX / TILE); tileX * TILE < toX; tileX++) {
    const originX = tileX * TILE;
    const startX = Math.max(0, fromX - originX);
    const endX = Math.min(TILE, toX - originX);
    if (endX <= startX) continue;
    ctx.drawImage(tileFor(tileX), startX, 0, endX - startX, h, originX + startX, y, endX - startX, h);
  }
}

interface JambColors {
  dark: string;
  light: string;
  cap: string;
}

function fillColumn(ctx: CanvasRenderingContext2D, color: string, column: Rect): void {
  ctx.fillStyle = color;
  ctx.fillRect(column.x, column.y, column.w, column.h);
}

/** Shaded door jambs on the edges of a face segment that touch a doorway. */
function drawFaceJambs(request: WallRequest, segment: [number, number], colors: JambColors): void {
  const { ctx, x, y, w } = request;
  const [start, end] = segment;
  const jambY = y + WALL_CAP_H;
  const jambH = WALL_FACE_H - WALL_CAP_H;
  if (end < x + w) {
    fillColumn(ctx, colors.dark, { x: end - 2, y: jambY, w: 2, h: jambH });
    fillColumn(ctx, shade(colors.cap, -0.08), { x: end - 1, y, w: 1, h: WALL_CAP_H });
  }
  if (start > x) {
    fillColumn(ctx, colors.light, { x: start, y: jambY, w: 1, h: jambH });
    fillColumn(ctx, colors.dark, { x: start + 1, y: jambY, w: 1, h: jambH });
    fillColumn(ctx, shade(colors.cap, 0.06), { x: start, y, w: 1, h: WALL_CAP_H });
  }
}

/** Draws a north wall face (cap, plaster and baseboard), leaving the doorways open with shaded jambs. */
export function drawWallFaceStrip(request: WallRequest): void {
  const { ctx, x, y, w, style } = request;
  const key = styleKey(style);
  const tileFor = (tileX: number) => {
    const variant = tileHash(7, tileX, 0) % 4;
    const column = tileX & 1;
    return tileCache.get(`w|${key}|${variant}|${column}`, () => toCanvas(wallFaceTile(style, variant, column)));
  };
  const colors: JambColors = { dark: shade(style.base, -0.14), light: shade(style.base, 0.04), cap: capColor(style) };
  for (const segment of solidSegments(x, w, request.doorways)) {
    drawTiled({ ctx, fromX: segment[0], toX: segment[1], y, h: WALL_FACE_H, tileFor });
    drawFaceJambs(request, segment, colors);
  }
}

/** Draws a wall cap (the lit top of a wall) over an arbitrary rectangle. */
export function drawWallCap(ctx: CanvasRenderingContext2D, area: Rect, style: WallStyle): void {
  const { x, y, w, h } = area;
  const cap = capColor(style);
  ctx.fillStyle = cap;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = shade(cap, 0.08);
  ctx.fillRect(x, y, w, 1);
  if (w > 2) ctx.fillRect(x, y, 1, h);
  ctx.fillStyle = shade(cap, -0.06);
  if (h > 2) ctx.fillRect(x, y + h - 1, w, 1);
  if (w > 2) ctx.fillRect(x + w - 1, y, 1, h);
}

/** Draws a south wall (one tile high: cap plus a short low wall), leaving the doorways open. */
export function drawSouthWallStrip(request: WallRequest): void {
  const { ctx, x, y, w, style } = request;
  const key = styleKey(style);
  const tileFor = (tileX: number) => {
    const column = tileX & 3;
    return tileCache.get(`s|${key}|${column}`, () => toCanvas(southWallTile(style, column)));
  };
  const cap = capColor(style);
  for (const [start, end] of solidSegments(x, w, request.doorways)) {
    drawTiled({ ctx, fromX: start, toX: end, y, h: TILE, tileFor });
    if (end < x + w) fillColumn(ctx, shade(cap, -0.08), { x: end - 1, y, w: 1, h: TILE });
    if (start > x) fillColumn(ctx, shade(cap, 0.08), { x: start, y, w: 1, h: TILE });
  }
}
