// Size of a floor chunk: floors are generated in blocks of CHUNK_TILES x CHUNK_TILES tiles from WORLD coordinates.
import { TILE } from '../../api.type';

/** Side of a floor chunk, in tiles. */
export const CHUNK_TILES = 8;
/** Side of a floor chunk, in pixels. */
export const CHUNK_PX = CHUNK_TILES * TILE;
