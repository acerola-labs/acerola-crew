// Deterministic random numbers for furniture details.
import { mulberry32 } from '../../../../shared/hash.util';

/** A source of floats in [0, 1) that always yields the same sequence for the same seed. */
export type Rng = () => number;

const SEED_MULTIPLIER = 2654435761;
const SALT_MULTIPLIER = 40503;
const SEED_MIXER = 0x5bd1e995;

/** Builds the random source of a furniture detail from the item seed and a salt that keeps details independent. */
export function rngOf(seed: number, salt = 0): Rng {
  return mulberry32(((seed * SEED_MULTIPLIER) ^ (salt * SALT_MULTIPLIER) ^ SEED_MIXER) >>> 0);
}

/** Picks one element of a list using the random source. */
export function pick<T>(rnd: Rng, items: readonly T[]): T {
  return items[Math.floor(rnd() * items.length) % items.length];
}
