// Floors generated in chunks of 8x8 tiles from WORLD coordinates (pure). That way wood planks, marble veins and concrete stains
// continue from one tile to the next without seams, and the cache is bounded by the size of the world, not by the shape of the areas.
import { TILE, type FloorKind } from '../api.type';
import { PixelBuf } from '../core/pixbuf.module';
import { CHUNK_PX, CHUNK_TILES } from './floor-chunk.data';
import { CONTINUOUS_PAINTERS, type ContinuousPainter } from './floor-continuous.module';
import { paintFallbackTile, TILE_PAINTERS, type TilePainter } from './floor-tile.module';
import { unitRandom } from './floor-noise.util';
import type { FloorOpts } from './floor.type';

export { CHUNK_PX, CHUNK_TILES } from './floor-chunk.data';
export { hash3 as h3 } from './floor-noise.util';
export type { FloorOpts } from './floor.type';

const CONTINUOUS_BY_KIND: Readonly<Partial<Record<FloorKind, ContinuousPainter>>> = CONTINUOUS_PAINTERS;
const TILE_BY_KIND: Readonly<Partial<Record<FloorKind, TilePainter>>> = TILE_PAINTERS;

/** A chunk's position, in chunk units. */
interface ChunkCoords {
  cx: number;
  cy: number;
}

/** Paints a chunk tile by tile; the buffer origin moves to each tile while it is painted. */
function paintTiledChunk(buf: PixelBuf, kind: FloorKind, chunk: ChunkCoords, opts: FloorOpts): void {
  const paintTile = TILE_BY_KIND[kind] ?? paintFallbackTile;
  for (let row = 0; row < CHUNK_TILES; row++) {
    for (let column = 0; column < CHUNK_TILES; column++) {
      const tileX = chunk.cx * CHUNK_TILES + column;
      const tileY = chunk.cy * CHUNK_TILES + row;
      buf.ox = column * TILE;
      buf.oy = row * TILE;
      paintTile(buf, { tileX, tileY, opts, random: (index) => unitRandom(tileX, tileY, index, opts.seed) });
    }
  }
  buf.ox = 0;
  buf.oy = 0;
}

/** Generates chunk (cx, cy), in chunk units, of a floor kind. */
export function floorChunk(kind: FloorKind, cx: number, cy: number, opts: FloorOpts): PixelBuf {
  const buf = new PixelBuf(CHUNK_PX, CHUNK_PX);
  const paintContinuous = CONTINUOUS_BY_KIND[kind];
  if (paintContinuous) paintContinuous(buf, { x: cx * CHUNK_PX, y: cy * CHUNK_PX }, opts.seed);
  else paintTiledChunk(buf, kind, { cx, cy }, opts);
  return buf;
}
