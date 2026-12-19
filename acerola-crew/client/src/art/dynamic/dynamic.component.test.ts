// Regression net for the animated drawings: a hash of every fillRect call (color and rectangle) over a grid of modes, sizes, times and
// seeds. The expected values were recorded from the drawings before they were split into modules; a refactor must not change them.
import { describe, expect, it } from 'vitest';
import type { ScreenMode } from '../api.type';
import { drawBoard, drawClock, drawScreen, drawWindowView, footballLance } from '../dynamic.component';
import { bounce, frac, h32 } from './fill.util';
import { skyAt } from './sky.util';

/** Records every fillRect as text and folds it into an FNV-1a style hash. */
function recorder(): { ctx: CanvasRenderingContext2D; digest: () => string; calls: () => number } {
  let hash = 0x811c9dc5;
  let calls = 0;
  const ctx = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      const text = `${this.fillStyle}|${x},${y},${w},${h};`;
      for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
      calls++;
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, digest: () => hash.toString(16), calls: () => calls };
}

const MODES: ScreenMode[] = [
  'off',
  'standby',
  'idle',
  'code',
  'terminal',
  'browser',
  'search',
  'chat',
  'docs',
  'tasks',
  'alert',
  'progress',
  'show',
  'game',
];
const SIZES: [number, number][] = [
  [5, 4],
  [8, 6],
  [14, 9],
  [20, 13],
  [34, 22],
  [50, 30],
  [0, 5],
];
const TIMES = [0, 123, 1500, 7777, 20000, 1.8e12, 1.8e12 + 4321];
const SEEDS = [0, 1, 2, 3, 5, 6, 97, 998, 12345, 4294967295];

/** Expected hash of every screen mode over the whole grid (recorded from the original implementation). */
const SCREEN_HASHES: Record<ScreenMode, string> = {
  off: '1f41f39b',
  standby: 'd9ff0fff',
  idle: '9cad41d2',
  code: '338f529',
  terminal: '768a0022',
  browser: '4e7c1b92',
  search: 'a6ebb5d0',
  chat: '66aca448',
  docs: 'edc4b235',
  tasks: 'bca88992',
  alert: '9373a01d',
  progress: '52d2ad2a',
  show: '2de75975',
  game: 'db596b73',
};

describe('animated drawings stay pixel-identical', () => {
  it.each(MODES)('screen mode %s', (mode) => {
    const rec = recorder();
    for (const [w, h] of SIZES)
      for (const t of TIMES) for (const seed of SEEDS) drawScreen(rec.ctx, { x: 3.4, y: 7.6, w, h }, mode, t, seed);
    expect(rec.calls()).toBeGreaterThan(0);
    expect(rec.digest()).toBe(SCREEN_HASHES[mode]);
  });

  it('window view over the day', () => {
    const rec = recorder();
    for (const hour of [-1, 0, 3, 5.7, 6.5, 7.5, 12, 17.2, 18.4, 19.5, 20.5, 23.9, 25])
      for (const [w, h] of SIZES)
        for (const t of TIMES) for (const seed of SEEDS) drawWindowView(rec.ctx, { x: 2, y: 3, w, h }, hour, t, seed);
    expect(rec.digest()).toBe('e84959f6');
  });

  it('kanban board', () => {
    const rec = recorder();
    const statuses = ['pending', 'in_progress', 'completed'] as const;
    const items = Array.from({ length: 40 }, (_, i) => ({ status: statuses[(i * 7) % 3] }));
    for (const count of [0, 1, 5, 40])
      for (const [w, h] of SIZES) for (const t of TIMES) drawBoard(rec.ctx, { x: 1, y: 2, w, h }, items.slice(0, count), t);
    expect(rec.digest()).toBe('5a0a615');
  });

  it('clock', () => {
    const rec = recorder();
    for (const date of [new Date(2024, 1, 1, 0, 0, 0), new Date(2024, 1, 1, 3, 17, 42), new Date(2024, 5, 9, 14, 59, 59)])
      for (const [w, h] of SIZES) drawClock(rec.ctx, { x: 1.5, y: 2.5, w, h }, date);
    expect(rec.digest()).toBe('cfca596b');
  });
});

describe('football plays', () => {
  it('splits time into plays of 7 s with a per-seed offset', () => {
    const play = footballLance(7000 - 13 * 5, 5);
    expect(play.lance).toBe(1);
    expect(play.progress).toBeCloseTo(0, 5);
    expect(play.period).toBe(7000);
    expect(play.goalAt).toBe(0.8);
  });

  it('is deterministic for the same instant and seed', () => {
    expect(footballLance(123456, 9)).toEqual(footballLance(123456, 9));
  });
});

describe('fill utilities', () => {
  it('h32 is deterministic and spreads small inputs', () => {
    expect(h32(1, 2)).toBe(h32(1, 2));
    expect(h32(1, 2)).not.toBe(h32(2, 1));
  });

  it('frac stays in [0, 1) also for negatives', () => {
    expect(frac(2.25)).toBeCloseTo(0.25);
    expect(frac(-0.25)).toBeCloseTo(0.75);
  });

  it('bounce goes up and back down within the span', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((step) => bounce(step, 4))).toEqual([0, 1, 2, 3, 4, 3, 2, 1]);
  });
});

describe('sky', () => {
  it('is fully night at midnight and fully day at noon', () => {
    expect(skyAt(0)).toMatchObject({ night: 1, day: 0 });
    expect(skyAt(12)).toMatchObject({ night: 0, day: 1 });
  });

  it('wraps hours outside 0..24', () => {
    expect(skyAt(25)).toEqual(skyAt(1));
    expect(skyAt(-1)).toEqual(skyAt(23));
  });
});
