// Tests of the deterministic hash and value noise behind the floors.
import { describe, expect, it } from 'vitest';
import { hash3, unitRandom, valueNoise } from './floor-noise.util';

describe('hash3', () => {
  it('is deterministic, unsigned 32-bit, and depends on every argument', () => {
    expect(hash3(1, 2, 3, 4)).toBe(hash3(1, 2, 3, 4));
    expect(hash3(1, 2, 3, 4)).toBeGreaterThanOrEqual(0);
    expect(hash3(1, 2, 3, 4)).toBeLessThan(2 ** 32);
    const variants = [hash3(2, 2, 3, 4), hash3(1, 3, 3, 4), hash3(1, 2, 4, 4), hash3(1, 2, 3, 5)];
    for (const other of variants) expect(other).not.toBe(hash3(1, 2, 3, 4));
  });
});

describe('unitRandom and valueNoise', () => {
  it('unitRandom stays in [0, 1)', () => {
    for (let i = 0; i < 200; i++) {
      const value = unitRandom(i, -i, i * 3, 7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('valueNoise stays in 0..1, is deterministic and equals the lattice value on lattice points', () => {
    for (let i = 0; i < 200; i++) {
      const value = valueNoise(i * 3.7, i * 1.3 - 40, 16, 5);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      expect(valueNoise(i * 3.7, i * 1.3 - 40, 16, 5)).toBe(value);
    }
    expect(valueNoise(32, 48, 16, 9)).toBeCloseTo(unitRandom(2, 3, 0, 9), 12);
  });
});
