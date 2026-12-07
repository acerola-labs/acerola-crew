// Deterministic hashing and smooth value noise in world coordinates: they make floor textures continue from one chunk to the next.

const HASH_PRIME_A = 0x9e3779b1;
const HASH_PRIME_B = 0x85ebca77;
const HASH_PRIME_C = 0xc2b2ae3d;
const HASH_PRIME_SEED = 0x27d4eb2f;
const MIX_MULTIPLIER_A = 0x2c1b3c6d;
const MIX_MULTIPLIER_B = 0x297a2d39;
/** 2^32: turns an unsigned 32-bit hash into a number in [0, 1). */
const HASH_RANGE = 4294967296;

/** Deterministic integer hash of up to 3 coordinates plus a seed (unsigned 32-bit). */
export function hash3(hashX: number, hashY: number, hashZ = 0, seed = 0): number {
  let hash =
    Math.imul(hashX | 0, HASH_PRIME_A) ^
    Math.imul(hashY | 0, HASH_PRIME_B) ^
    Math.imul(hashZ | 0, HASH_PRIME_C) ^
    Math.imul(seed | 0, HASH_PRIME_SEED);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, MIX_MULTIPLIER_A);
  hash ^= hash >>> 12;
  hash = Math.imul(hash, MIX_MULTIPLIER_B);
  hash ^= hash >>> 15;
  return hash >>> 0;
}

/** Deterministic pseudo-random number in [0, 1) from up to 3 coordinates plus a seed. */
export function unitRandom(hashX: number, hashY: number, hashZ = 0, seed = 0): number {
  return hash3(hashX, hashY, hashZ, seed) / HASH_RANGE;
}

/** Smooth (bilinear, smoothstep-eased) value noise in world coordinates, 0..1; `cell` is the size in px of one noise lattice cell. */
export function valueNoise(x: number, y: number, cell: number, seed: number): number {
  const gridX = Math.floor(x / cell);
  const gridY = Math.floor(y / cell);
  const fractionX = x / cell - gridX;
  const fractionY = y / cell - gridY;
  const easeX = fractionX * fractionX * (3 - 2 * fractionX);
  const easeY = fractionY * fractionY * (3 - 2 * fractionY);
  const topLeft = unitRandom(gridX, gridY, 0, seed);
  const topRight = unitRandom(gridX + 1, gridY, 0, seed);
  const bottomLeft = unitRandom(gridX, gridY + 1, 0, seed);
  const bottomRight = unitRandom(gridX + 1, gridY + 1, 0, seed);
  return (
    topLeft +
    (topRight - topLeft) * easeX +
    (bottomLeft - topLeft) * easeY +
    (topLeft - topRight - bottomLeft + bottomRight) * easeX * easeY
  );
}
