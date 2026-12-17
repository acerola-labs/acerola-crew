import { describe, expect, it } from 'vitest';
import { PtyError } from './error.util';
import { clampInt, pickAccount, requestedSize, requireDirectory } from './plan.util';

const accounts = [
  { id: 'a', dir: '/a', isDefault: false },
  { id: 'b', dir: '/b', isDefault: true },
];

describe('plan', () => {
  it('clamps and rounds integers, with a fallback for anything else', () => {
    expect(clampInt(10.6, 1, 20, 5)).toBe(11);
    expect(clampInt(99, 1, 20, 5)).toBe(20);
    expect(clampInt('x', 1, 20, 5)).toBe(5);
    expect(requestedSize({ cols: 1, rows: 1000 })).toEqual({ cols: 20, rows: 200 });
    expect(requestedSize({})).toEqual({ cols: 100, rows: 30 });
  });

  it('picks the asked account, else the default one, else the first', () => {
    expect(pickAccount(accounts, 'a').id).toBe('a');
    expect(pickAccount(accounts, undefined).id).toBe('b');
    expect(pickAccount([{ id: 'z', dir: '/z', isDefault: false }], undefined).id).toBe('z');
    expect(() => pickAccount(accounts, 'x')).toThrow(PtyError);
    expect(() => pickAccount([], undefined)).toThrow(PtyError);
  });

  it('only accepts an absolute path of an existing folder', () => {
    expect(() => requireDirectory('relative')).toThrow(PtyError);
    expect(() => requireDirectory(undefined)).toThrow(PtyError);
    expect(requireDirectory(process.cwd())).toBe(process.cwd());
    expect(() => requireDirectory(`${process.cwd()}/does-not-exist-xyz`)).toThrow(PtyError);
  });
});
