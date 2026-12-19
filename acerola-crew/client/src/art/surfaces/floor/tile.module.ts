// Floors painted one 16x16 tile at a time (carpet, checkered and white tile, grass, street). Each painter draws into the tile at the
// buffer's current origin, using the tile's world coordinates for its pseudo-random details.
import { TILE } from '../../api.type';
import { mix, ramp, shade, type Ramp } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import type { FloorOpts } from './floor.type';
import { valueNoise } from './noise.util';

/** Half a tile: the size of one checkered or grouted square. */
const HALF_TILE = TILE / 2;

/** Everything a tile painter needs to know about the tile it paints. */
export interface TileContext {
  /** Tile coordinates in the world (in tiles). */
  tileX: number;
  tileY: number;
  /** Floor options (seed and tints). */
  opts: FloorOpts;
  /** Deterministic number in [0, 1) for this tile; `index` picks which of the tile's random values. */
  random: (index: number) => number;
}

/** Draws one floor tile into the buffer at its current origin. */
export type TilePainter = (buf: PixelBuf, tile: TileContext) => void;

// ---------------------------------------------------------------- carpet

const CARPET_DEFAULT_TINT = '#c9d1dc';

/** Discrete weave whose direction alternates between neighboring tiles. */
function paintCarpetWeave(buf: PixelBuf, base: string, odd: number): void {
  const weave = shade(base, -0.018);
  for (let line = 1; line < TILE - 1; line += 3) {
    for (let k = 1; k < TILE - 1; k++) {
      if ((k + line) % 4 === 0) continue;
      if (odd) buf.set(k, line, weave);
      else buf.set(line, k, weave);
    }
  }
}

function paintCarpetSpeckles(buf: PixelBuf, base: string, random: TileContext['random']): void {
  for (let i = 0; i < 3; i++) {
    buf.set(Math.floor(random(i) * 14) + 1, Math.floor(random(i + 9) * 14) + 1, shade(base, i % 2 ? 0.03 : -0.035));
  }
}

/** Darker bottom and right edges, lighter top and left edges. */
function paintCarpetBevel(buf: PixelBuf, base: string): void {
  buf.hline(0, TILE - 1, TILE - 1, shade(base, -0.06));
  buf.vline(TILE - 1, 0, TILE - 1, shade(base, -0.06));
  buf.hline(0, TILE - 2, 0, shade(base, 0.025));
  buf.vline(0, 0, TILE - 2, shade(base, 0.025));
}

/** Modular carpet tiles: a discrete weave that alternates direction (a checkerboard of orientations). */
function paintCarpet(buf: PixelBuf, tile: TileContext): void {
  const first = tile.opts.tint ?? CARPET_DEFAULT_TINT;
  const second = tile.opts.tint2 ?? shade(first, -0.03);
  const odd = (tile.tileX + tile.tileY) & 1;
  const base = mix(first, second, odd ? 0.55 : 0.15);
  buf.rect(0, 0, TILE, TILE, base);
  paintCarpetWeave(buf, base, odd);
  paintCarpetSpeckles(buf, base, tile.random);
  paintCarpetBevel(buf, base);
}

// ---------------------------------------------------------------- tile_check

const CHECK_LIGHT = '#f2ede4';
const CHECK_DARK = '#d2d8de';

/** One 8x8 square (at `column`, `row` of the 2x2 grid) of the checkered floor: lit top edge, shaded bottom and right edges, rare speck. */
function paintCheckSquare(buf: PixelBuf, tile: TileContext, square: { column: number; row: number }): void {
  const { column, row } = square;
  const left = column * HALF_TILE;
  const top = row * HALF_TILE;
  const color = (column + row + tile.tileX + tile.tileY) % 2 ? CHECK_DARK : CHECK_LIGHT;
  buf.rect(left, top, HALF_TILE, HALF_TILE, color);
  buf.hline(left, left + 6, top, shade(color, 0.02));
  buf.hline(left, left + 7, top + 7, shade(color, -0.045));
  buf.vline(left + 7, top, top + 7, shade(color, -0.045));
  if (tile.random(column + row * 2) < 0.3)
    buf.set(left + 2 + Math.floor(tile.random(5) * 4), top + 2 + Math.floor(tile.random(6) * 4), shade(color, -0.02));
}

/** Checkered tile floor (kitchen). */
function paintTileCheck(buf: PixelBuf, tile: TileContext): void {
  for (let row = 0; row < 2; row++) {
    for (let column = 0; column < 2; column++) paintCheckSquare(buf, tile, { column, row });
  }
}

// ---------------------------------------------------------------- tile_white

const WHITE_TILE = '#eef2f5';
const WHITE_GROUT = '#d3dae1';
const WHITE_HIGHLIGHT = '#fbfcfd';
const WHITE_STAIN = '#e4eaef';

/** White bathroom tiles: 8x8 squares with grout, a lit corner on each and a rare stain. */
function paintTileWhite(buf: PixelBuf, tile: TileContext): void {
  buf.rect(0, 0, TILE, TILE, WHITE_TILE);
  for (let square = 0; square < 2; square++) {
    buf.hline(0, TILE - 1, square * HALF_TILE + 7, WHITE_GROUT);
    buf.vline(square * HALF_TILE + 7, 0, TILE - 1, WHITE_GROUT);
  }
  for (let row = 0; row < 2; row++)
    for (let column = 0; column < 2; column++) buf.hline(column * HALF_TILE, column * HALF_TILE + 2, row * HALF_TILE, WHITE_HIGHLIGHT);
  if (tile.random(1) < 0.4) buf.set(Math.floor(tile.random(2) * 14), Math.floor(tile.random(3) * 14), WHITE_STAIN);
}

// ---------------------------------------------------------------- grass

const GRASS_DEFAULT_TINT = '#6cab57';
const DAISY_PETALS = ['#ffffff', '#f7d154', '#f28fb0', '#b9a2f0'] as const;
const DAISY_CENTER = '#f2c14e';

/** Scattered blades: a light or dark dot, sometimes with a lighter dot on top. */
function paintGrassBlades(buf: PixelBuf, base: string, random: TileContext['random']): void {
  for (let i = 0; i < 12; i++) {
    const x = Math.floor(random(i) * TILE);
    const y = Math.floor(random(i + 20) * TILE);
    const color = random(i + 40) < 0.5 ? shade(base, 0.05) : shade(base, -0.05);
    buf.set(x, y, color);
    if (random(i + 60) < 0.5) buf.set(x, y - 1, shade(color, 0.03));
  }
}

/** Darker three-pronged tufts. */
function paintGrassTufts(buf: PixelBuf, greens: Ramp, random: TileContext['random']): void {
  for (let i = 0; i < 2; i++) {
    const x = 2 + Math.floor(random(i + 80) * 12);
    const y = 3 + Math.floor(random(i + 90) * 11);
    buf.set(x, y, greens.dd);
    buf.set(x - 1, y - 1, greens.dk);
    buf.set(x + 1, y - 1, greens.dk);
    buf.set(x, y - 2, greens.lt);
  }
}

function paintDaisy(buf: PixelBuf, random: TileContext['random']): void {
  const x = 3 + Math.floor(random(100) * 10);
  const y = 3 + Math.floor(random(101) * 10);
  const petal = DAISY_PETALS[Math.floor(random(102) * 4)];
  buf.set(x, y, petal);
  buf.set(x + 1, y, petal);
  buf.set(x, y - 1, petal);
  buf.set(x + 1, y + 1, DAISY_CENTER);
}

/** Grass. A `tint` re-colors the ground for a seasonal map (snow, murky autumn grass); daisies only grow on plain grass. */
function paintGrass(buf: PixelBuf, tile: TileContext): void {
  const greens = ramp(tile.opts.tint ?? GRASS_DEFAULT_TINT, 0.045);
  const patch = valueNoise(tile.tileX * TILE, tile.tileY * TILE, 48, tile.opts.seed + 5);
  const base = mix(greens.dk, greens.lt, patch);
  buf.rect(0, 0, TILE, TILE, base);
  paintGrassBlades(buf, base, tile.random);
  paintGrassTufts(buf, greens, tile.random);
  if (!tile.opts.tint && tile.random(99) < 0.12) paintDaisy(buf, tile.random);
}

// ---------------------------------------------------------------- street

const ASPHALT_DARK = '#4b4f58';
const ASPHALT_LIGHT = '#565a63';
const ASPHALT_PEBBLE_LIGHT = '#5f636c';
const ASPHALT_PEBBLE_DARK = '#43464e';

/** Asphalt with slow blotches and scattered pebbles. */
function paintStreet(buf: PixelBuf, tile: TileContext): void {
  const blotch = valueNoise(tile.tileX * TILE, tile.tileY * TILE, 64, tile.opts.seed + 9);
  buf.rect(0, 0, TILE, TILE, mix(ASPHALT_DARK, ASPHALT_LIGHT, blotch));
  for (let i = 0; i < 14; i++) {
    buf.set(
      Math.floor(tile.random(i) * TILE),
      Math.floor(tile.random(i + 30) * TILE),
      tile.random(i + 60) < 0.5 ? ASPHALT_PEBBLE_LIGHT : ASPHALT_PEBBLE_DARK,
    );
  }
}

/** Plain light gray, for a floor kind with no painter. */
export const paintFallbackTile: TilePainter = (buf) => buf.rect(0, 0, TILE, TILE, '#dcdedf');

/** The tile painter of each floor kind drawn one tile at a time. */
export const TILE_PAINTERS = {
  carpet: paintCarpet,
  tile_check: paintTileCheck,
  tile_white: paintTileWhite,
  grass: paintGrass,
  street: paintStreet,
} as const satisfies Partial<Record<string, TilePainter>>;
