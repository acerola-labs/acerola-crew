import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitBox, loadBox, MIN_H, MIN_W, resizedBox, saveBox, type Box } from './movable-box.util';

const start: Box = { x: 100, y: 200, w: 400, h: 300 };
const screen = { width: 1000, height: 800, minTop: 70 };

describe('resizedBox', () => {
  const never = () => {
    throw new Error('minTop must be read only when the top edge moves');
  };

  it('east and south grow the size and keep the corner', () => {
    expect(resizedBox('e', start, { dx: 50, dy: 99 }, never)).toEqual({ x: 100, y: 200, w: 450, h: 300 });
    expect(resizedBox('s', start, { dx: 99, dy: -40 }, never)).toEqual({ x: 100, y: 200, w: 400, h: 260 });
  });

  it('never goes below the minimum size', () => {
    expect(resizedBox('se', start, { dx: -900, dy: -900 }, never)).toMatchObject({ w: MIN_W, h: MIN_H });
  });

  it('west moves the left edge and keeps the right one', () => {
    const box = resizedBox('w', start, { dx: 60, dy: 0 }, never);
    expect(box).toMatchObject({ x: 160, w: 340 });
    expect(box.x + box.w).toBe(start.x + start.w);
  });

  it('north keeps the bottom edge and stops at the top limit', () => {
    expect(resizedBox('n', start, { dx: 0, dy: -50 }, () => 70)).toMatchObject({ y: 150, h: 350 });
    const stopped = resizedBox('n', start, { dx: 0, dy: -900 }, () => 70);
    expect(stopped.y).toBe(70);
    expect(stopped.y + stopped.h).toBe(start.y + start.h);
  });
});

describe('fitBox', () => {
  it('leaves a box that already fits', () => {
    expect(fitBox(start, screen)).toEqual(start);
  });

  it('keeps a piece of the window on screen and the bar below the top limit', () => {
    expect(fitBox({ x: 5000, y: -50, w: 400, h: 300 }, screen)).toEqual({ x: 920, y: 70, w: 400, h: 300 });
    expect(fitBox({ x: -5000, y: 0, w: 400, h: 300 }, screen).x).toBe(-320);
  });

  it('shrinks to the screen and above the minimum size', () => {
    expect(fitBox({ x: 0, y: 500, w: 4000, h: 900 }, screen)).toMatchObject({ w: 1000, h: 292 });
    expect(fitBox({ x: 0, y: 0, w: 10, h: 10 }, screen)).toMatchObject({ w: MIN_W, h: MIN_H });
  });
});

describe('saved box', () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  afterEach(() => storage.clear());

  it('round trips a box with rounded numbers and forgets it on null', () => {
    saveBox('k', { x: 1.4, y: 2.6, w: 300.2, h: 160.9 });
    expect(loadBox('k')).toEqual({ x: 1, y: 3, w: 300, h: 161 });
    saveBox('k', null);
    expect(loadBox('k')).toBeNull();
  });

  it('ignores garbage and boxes with missing or non-numeric fields', () => {
    storage.set('k', 'not json');
    expect(loadBox('k')).toBeNull();
    storage.set('k', JSON.stringify({ x: 1, y: 'a', w: 2, h: 3 }));
    expect(loadBox('k')).toBeNull();
    storage.set('k', JSON.stringify({ x: 1, y: 2, w: 3 }));
    expect(loadBox('k')).toBeNull();
  });
});
