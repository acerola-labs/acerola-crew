import { describe, expect, it } from 'vitest';
import { lookup, num, rec, str, toMs } from './values.util';

describe('values', () => {
  it('reads each shape or returns undefined', () => {
    expect(rec({ a: 1 })).toEqual({ a: 1 });
    expect(rec([1])).toBeUndefined();
    expect(str('  ')).toBeUndefined();
    expect(str('x')).toBe('x');
    expect(num(Number.NaN)).toBeUndefined();
    expect(num(3)).toBe(3);
    expect(toMs('2026-01-01T00:00:00.000Z')).toBe(Date.UTC(2026, 0, 1));
    expect(toMs('nope')).toBeUndefined();
  });

  it('looks up only the own entries of a table', () => {
    const table = { a: 1 };
    expect(lookup(table, 'a')).toBe(1);
    expect(lookup(table, 'constructor')).toBeUndefined();
    expect(lookup(table, 5)).toBeUndefined();
  });
});
