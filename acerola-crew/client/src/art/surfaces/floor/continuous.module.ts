// Floors whose pattern runs across tile (and chunk) borders: wood planks, concrete slabs, marble slabs and the sidewalk. Each one is
// a function from a WORLD pixel to a color, so neighboring chunks line up without seams.
import { mix, parseColor, shade, type RGBA } from '../../core/color/color.module';
import type { PixelBuf } from '../../core/pixbuf/pixbuf.module';
import { CHUNK_PX } from './chunk.data';
import { hash3, valueNoise } from './noise.util';

/** Top-left corner of a chunk in world pixels. */
export interface ChunkOrigin {
  x: number;
  y: number;
}

/** Paints a whole chunk of a continuous floor. */
export type ContinuousPainter = (buf: PixelBuf, origin: ChunkOrigin, seed: number) => void;

/** The color of the world pixel (worldX, worldY). */
type ColorAt = (worldX: number, worldY: number, seed: number) => RGBA;

/** Wraps a world-pixel color function into a painter that fills the whole chunk. */
function continuousPainter(colorAt: ColorAt): ContinuousPainter {
  return (buf, origin, seed) => {
    for (let pixelY = 0; pixelY < CHUNK_PX; pixelY++) {
      for (let pixelX = 0; pixelX < CHUNK_PX; pixelX++) buf.put(pixelX, pixelY, colorAt(origin.x + pixelX, origin.y + pixelY, seed));
    }
  };
}

/** Brightness levels of the smooth concrete and marble gradients. */
const LEVELS = 16;
/** Slabs of concrete and marble are 2x2 tiles (32px); the last pixel row and column of each slab is the seam. */
const SLAB_SIZE = 32;
const SLAB_MASK = SLAB_SIZE - 1;

function levelOf(noise: number): number {
  return Math.min(LEVELS - 1, Math.floor(noise * LEVELS));
}

function gradientOf(first: string, last: string): RGBA[] {
  return Array.from({ length: LEVELS }, (_, i) => parseColor(mix(first, last, i / (LEVELS - 1))));
}

// ---------------------------------------------------------------- wood

const WOOD_TONES = ['#c99668', '#c48f61', '#cf9f72', '#c6925f'] as const;
const PLANK_HEIGHT = 4;
const PLANK_LENGTH = 48;

/** Which color of a plank's tone a pixel gets; the values index into each tone's list below. */
const WoodShade = { NORMAL: 0, TOP: 1, BASE: 2, GRAIN: 3, SEAM: 4, AFTER_SEAM: 5, KNOT: 6 } as const;

/** [tone][WoodShade]: normal, top edge, bottom edge, grain, end seam, just after the seam, knot. */
const WOOD: readonly (readonly RGBA[])[] = WOOD_TONES.map((tone) =>
  [tone, shade(tone, 0.03), shade(tone, -0.075), shade(tone, -0.03), shade(tone, -0.1), shade(tone, 0.03), shade(tone, -0.12)].map(
    (color) => parseColor(color),
  ),
);

/** The shade of a plank pixel that is neither on a seam nor on the top or bottom edge: knot, grain or plain wood. */
function woodInteriorShade(inX: number, inY: number, plankHash: number): number {
  if (inY === 2 && inX === 10 + ((plankHash >>> 12) % 20) && (plankHash >>> 20) % 5 === 0) return WoodShade.KNOT;
  if (inY === 1 + ((plankHash >>> 5) % 2) && (inX + (plankHash >>> 8)) % 23 < 7) return WoodShade.GRAIN;
  return inX === 1 ? WoodShade.AFTER_SEAM : WoodShade.NORMAL;
}

function woodShade(inX: number, inY: number, plankHash: number): number {
  if (inX === 0) return WoodShade.SEAM;
  if (inY === PLANK_HEIGHT - 1) return WoodShade.BASE;
  if (inY === 0) return inX === 1 ? WoodShade.AFTER_SEAM : WoodShade.TOP;
  return woodInteriorShade(inX, inY, plankHash);
}

/** Wood planks: 4px tall, 48px long, with staggered seams, grain and knots. */
function woodColorAt(worldX: number, worldY: number, seed: number): RGBA {
  const row = Math.floor(worldY / PLANK_HEIGHT);
  const stagger = hash3(row, 0, 1, seed) % PLANK_LENGTH;
  const shiftedX = worldX + stagger;
  const plank = Math.floor(shiftedX / PLANK_LENGTH);
  const plankHash = hash3(row, plank, 2, seed);
  const tone = WOOD[plankHash % WOOD.length];
  return tone[woodShade(shiftedX - plank * PLANK_LENGTH, worldY - row * PLANK_HEIGHT, plankHash)];
}

// ---------------------------------------------------------------- concrete

const CONCRETE = gradientOf('#d6d9dc', '#e4e6e8');
const CONCRETE_EDGE: readonly RGBA[] = CONCRETE.map((color) => parseColor(shade(`rgb(${color[0]},${color[1]},${color[2]})`, 0.02)));
const CONCRETE_SEAM = parseColor('#c8cdd2');
const CONCRETE_SPECKS = [parseColor('#cdd1d5'), parseColor('#eceeef')] as const;
/** One pixel in this many (roughly) gets a speck of either kind. */
const CONCRETE_SPECK_PERIOD = 61;

/** Polished light concrete in 2x2-tile slabs, with soft continuous stains. */
function concreteColorAt(worldX: number, worldY: number, seed: number): RGBA {
  const slabX = worldX & SLAB_MASK;
  const slabY = worldY & SLAB_MASK;
  if (slabX === SLAB_MASK || slabY === SLAB_MASK) return CONCRETE_SEAM;
  const speck = hash3(worldX, worldY, 3, seed) % CONCRETE_SPECK_PERIOD;
  if (speck < CONCRETE_SPECKS.length) return CONCRETE_SPECKS[speck];
  const stain = valueNoise(worldX, worldY, 26, seed) * 0.6 + valueNoise(worldX, worldY, 7, seed + 3) * 0.4;
  const level = levelOf(stain);
  return slabX === 0 || slabY === 0 ? CONCRETE_EDGE[level] : CONCRETE[level];
}

// ---------------------------------------------------------------- marble

const MARBLE = gradientOf('#ebe8e3', '#f5f3f0');
const MARBLE_VEINS = [parseColor('#e2e3e6'), parseColor('#cfd2d7')] as const;
const MARBLE_SEAM = parseColor('#d6d3ce');

/** The sine wave that draws a slab's veins: a vein is where it peaks. */
function marbleVeinWave(worldX: number, worldY: number, slabHash: number, seed: number): number {
  const slope = (slabHash % 1000) / 1000;
  return Math.sin(worldX * 0.08 + worldY * (0.14 + slope * 0.1) + valueNoise(worldX, worldY, 14, seed + 12) * 2.4 + slope * 6.28);
}

/** White marble in 2x2-tile slabs, with continuous gray veins inside each slab. */
function marbleColorAt(worldX: number, worldY: number, seed: number): RGBA {
  if ((worldX & SLAB_MASK) === SLAB_MASK || (worldY & SLAB_MASK) === SLAB_MASK) return MARBLE_SEAM;
  const slabHash = hash3(worldX >> 5, worldY >> 5, 4, seed);
  // Only some slabs have veins (one or two soft, continuous lines).
  const veined = (slabHash >>> 12) % 5 < 2;
  const wave = veined ? marbleVeinWave(worldX, worldY, slabHash, seed) : 0;
  if (wave > 0.997) return MARBLE_VEINS[1];
  if (wave > 0.986) return MARBLE_VEINS[0];
  return MARBLE[levelOf(valueNoise(worldX, worldY, 20, seed + 11))];
}

// ---------------------------------------------------------------- sidewalk

const WALK_TONES = ['#d3cdc2', '#cfc8bc', '#d8d2c8'] as const;
const WalkShade = { NORMAL: 0, JOINT: 1, LIT_EDGE: 2, STAIN: 3 } as const;
/** [tone][WalkShade]: normal, joint, lit edge, stain. */
const WALK: readonly (readonly RGBA[])[] = WALK_TONES.map((tone) =>
  [tone, '#b8b1a5', shade(tone, 0.03), shade(tone, -0.05)].map((color) => parseColor(color)),
);
const PAVER_WIDTH = 16;
const PAVER_HEIGHT = 8;
/** One pixel in this many gets a stain. */
const WALK_STAIN_PERIOD = 41;

/** Sidewalk of 16x8 pavers in staggered rows. */
function sidewalkColorAt(worldX: number, worldY: number, seed: number): RGBA {
  const row = worldY >> 3;
  const stagger = row & 1 ? PAVER_WIDTH / 2 : 0;
  const inX = (worldX + stagger) & (PAVER_WIDTH - 1);
  const inY = worldY & (PAVER_HEIGHT - 1);
  const tone = WALK[hash3((worldX + stagger) >> 4, row, 5, seed) % WALK.length];
  if (inY === PAVER_HEIGHT - 1 || inX === PAVER_WIDTH - 1) return tone[WalkShade.JOINT];
  if (inY === 0 || inX === 0) return tone[WalkShade.LIT_EDGE];
  return hash3(worldX, worldY, 6, seed) % WALK_STAIN_PERIOD === 0 ? tone[WalkShade.STAIN] : tone[WalkShade.NORMAL];
}

/** The painter of each floor kind whose pattern is continuous across tiles. */
export const CONTINUOUS_PAINTERS = {
  wood: continuousPainter(woodColorAt),
  concrete: continuousPainter(concreteColorAt),
  marble: continuousPainter(marbleColorAt),
  sidewalk: continuousPainter(sidewalkColorAt),
} as const satisfies Partial<Record<string, ContinuousPainter>>;
