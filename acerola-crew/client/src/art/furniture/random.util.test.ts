// Tests of the deterministic random source used by furniture details.
import { describe, expect, it } from 'vitest';
import { pick, rngOf } from './random.util';

function sequence(seed: number, salt?: number): number[] {
  const rnd = rngOf(seed, salt);
  return Array.from({ length: 8 }, () => rnd());
}

describe('rngOf', () => {
  it('yields the same sequence for the same seed and salt', () => {
    expect(sequence(3, 7)).toEqual(sequence(3, 7));
  });

  it('yields different sequences for different seeds or salts', () => {
    expect(sequence(3, 7)).not.toEqual(sequence(4, 7));
    expect(sequence(3, 7)).not.toEqual(sequence(3, 8));
  });

  it('only yields floats in [0, 1)', () => {
    for (const value of sequence(11)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('pick', () => {
  it('returns an element of the list, driven by the random source', () => {
    expect(pick(() => 0, ['a', 'b', 'c'])).toBe('a');
    expect(pick(() => 0.5, ['a', 'b', 'c'])).toBe('b');
    expect(pick(() => 0.99, ['a', 'b', 'c'])).toBe('c');
  });

  it('always stays inside the list for any seed', () => {
    const items = ['a', 'b', 'c', 'd'];
    for (let seed = 0; seed < 50; seed++) expect(items).toContain(pick(rngOf(seed), items));
  });
});
