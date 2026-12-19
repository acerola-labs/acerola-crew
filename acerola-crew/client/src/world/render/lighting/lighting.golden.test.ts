// Regression net for the lighting passes: a fake canvas records every call (and every property write), so a hash of the
// sequence pins what the light map and the glows draw for a fixed scene across the whole day. A refactor must not change it.
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/world/render/lighting.golden.test.ts
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtModule } from '../../../art/api.type';
import { Lighting, type LightScene } from './lighting.component';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'lighting.golden.json');

interface FakeCanvas {
  width: number;
  height: number;
  log: string[];
  getContext: () => unknown;
}

const sha = (text: string): string => createHash('sha1').update(text).digest('hex');

/** Label of a canvas used as a drawImage source: its size plus a hash of how it was painted. */
const labelOf = (canvas: FakeCanvas): string => `${canvas.width}x${canvas.height}:${sha(canvas.log.join('\n'))}`;

const render = (value: unknown): string =>
  typeof value === 'object' && value !== null && 'log' in value ? labelOf(value as FakeCanvas) : JSON.stringify(value);

/** A recording stand-in for a 2D context: every method call and property write lands in the canvas log. */
function fakeContext(canvas: FakeCanvas): unknown {
  const state: Record<string, unknown> = {};
  return new Proxy(state, {
    set: (target, key, value) => {
      target[String(key)] = value;
      canvas.log.push(`set ${String(key)}=${render(value)}`);
      return true;
    },
    get: (target, key) => {
      const name = String(key);
      if (name in target) return target[name];
      return (...args: unknown[]) => {
        canvas.log.push(`${name}(${args.map(render).join(',')})`);
        if (name === 'createRadialGradient' || name === 'createLinearGradient')
          return { addColorStop: (...stop: unknown[]) => canvas.log.push(`stop(${stop.map(render).join(',')})`) };
        return undefined;
      };
    },
  });
}

/** Installs a fake document and returns the canvases created, in order. */
function stubDocument(): FakeCanvas[] {
  const canvases: FakeCanvas[] = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas: FakeCanvas = { width: 0, height: 0, log: [], getContext: () => fakeContext(canvas) };
      canvases.push(canvas);
      return canvas;
    },
  });
  return canvases;
}

const sprite = {
  base: {
    canvas: { width: 24, height: 40 },
    ax: 12,
    ay: 38,
    rects: { glass: { x: 4, y: 3, w: 16, h: 10 }, glow: { x: 9, y: 2, w: 6, h: 6 } },
  },
};
const art = { furnitureSprites: (kind: string) => (kind === 'window' || kind === 'floor_lamp' ? sprite : null) } as unknown as ArtModule;

const furniture = (kind: string, ax: number, ay: number, id: string) => ({ id, kind, seed: 1, ax, ay, order: 0, areaId: 'x', states: [] });
const wallItem = (kind: string, cx: number, baseY: number, id: string, areaId: string) => ({
  id,
  kind,
  seed: 2,
  cx,
  baseY,
  on: 'face',
  order: 0,
  areaId,
});
const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

const roomState = { phase: 'ready', lightOn: true, light: (now: number) => 0.5 + 0.5 * Math.sin(now / 9000), progress: () => 0.5 };
const buildingRoom = { phase: 'building', lightOn: true, light: () => 0.2, progress: () => 0.6 };

const areas = new Map<string, unknown>([
  [
    'a0',
    {
      id: 'a0',
      layout: { kind: 'office', rect: rect(0, 0, 16, 12), shade: rect(0, 32, 256, 160) },
      room: roomState,
      px: rect(0, 0, 256, 192),
      furniture: [
        furniture('desk', 60, 90, 'f1'),
        furniture('desk_back', 120, 90, 'f2'),
        furniture('floor_lamp', 200, 80, 'f3'),
        furniture('arcade', 30, 150, 'f4'),
      ],
      wallItems: [wallItem('window', 80, 40, 'w1', 'a0'), wallItem('tv', 150, 40, 'w2', 'a0')],
    },
  ],
  [
    'a1',
    {
      id: 'a1',
      layout: { kind: 'office', rect: rect(16, 12, 16, 12), shade: rect(256, 224, 256, 160) },
      room: buildingRoom,
      px: rect(256, 192, 256, 192),
      furniture: [furniture('vending_machine', 300, 300, 'f5')],
      wallItems: [],
    },
  ],
  [
    'a2',
    {
      id: 'a2',
      layout: { kind: 'cafe', rect: rect(32, 0, 8, 12) },
      px: rect(512, 0, 128, 192),
      furniture: [furniture('vending_machine', 540, 100, 'f6'), furniture('floor_lamp', 600, 90, 'f7')],
      wallItems: [wallItem('window', 560, 40, 'w3', 'a2')],
    },
  ],
  ['a3', { id: 'a3', layout: { kind: 'corridor', rect: rect(0, 12, 40, 4) }, px: rect(0, 192, 640, 64), furniture: [], wallItems: [] }],
  [
    'a4',
    {
      id: 'a4',
      layout: { kind: 'office', rect: rect(8, 24, 8, 5) },
      room: { ...roomState, lightOn: false },
      px: rect(128, 384, 128, 80),
      furniture: [],
      wallItems: [],
    },
  ],
]);

const scene = {
  areas,
  exterior: {
    bounds: rect(-2, -3, 44, 36),
    props: [
      { kind: 'lamp', x: 100, y: 200 },
      { kind: 'lamp', x: 400, y: 230 },
      { kind: 'totem', x: 20, y: 220 },
      { kind: 'bush', x: 60, y: 10 },
      { kind: 'tree', x: 300, y: 15 },
      { kind: 'flowers', x: 500, y: 30 },
    ],
  },
  shells: [
    { slot: 1, rect: rect(0, 0, 8, 4) },
    { slot: 2, rect: rect(8, 24, 8, 3) },
    { slot: 3, rect: rect(16, 0, 8, 4) },
  ],
  shellWindows: [wallItem('window', 40, 60, 'sw1', 'shell:1'), wallItem('window', 300, 60, 'sw3', 'shell:3')],
  cars: [
    { x: 100, y: 250, dir: 1 },
    { x: 300, y: 270, dir: -1 },
    { x: 5000, y: 0, dir: 1 },
  ],
  roomInSlot: (slot: number) => (slot === 2 ? roomState : undefined),
  deskScreen: (f: { id: string }) => (f.id === 'f1' ? 'active' : f.id === 'f2' ? 'idle' : 'off'),
} as unknown as LightScene;

const sim = { building: { cols: 3 }, chars: new Map([['c1', { gone: false, inside: false, tx: 34, ty: 3 }]]) };
const VIEWS = [rect(-40, -40, 700, 600), rect(100, 50, 200, 150)];
const HOURS = [0, 3, 5.5, 6.5, 7.5, 10, 12, 16.5, 17.5, 18.5, 19.2, 21, 23.5];

/** Hash of what one lighting instance draws for every hour and view. */
function dayLog(): Record<string, string> {
  const canvases = stubDocument();
  const out: Record<string, string> = {};
  const lighting = new Lighting(art, sim as never);
  const ctxLog: string[] = [];
  const ctx = fakeContext({ width: 0, height: 0, log: ctxLog, getContext: () => null }) as CanvasRenderingContext2D;
  let now = 1000;
  for (const hour of HOURS) {
    now += 6000;
    lighting.update(now, 'auto', null, new Date(2026, 5, 1, Math.floor(hour), Math.round((hour % 1) * 60)));
    for (const [index, view] of VIEWS.entries()) {
      ctxLog.length = 0;
      const box = { x0: view.x, y0: view.y, x1: view.x + view.w, y1: view.y + view.h };
      lighting.drawAmbient(ctx, scene, box, now, 0.05);
      lighting.drawGlows(ctx, scene, box, now);
      out[`${hour}:${index}`] = sha(ctxLog.join('\n'));
    }
  }
  // the light map itself and every cached sprite
  out.canvases = sha(
    canvases
      .map((canvas) => labelOf(canvas))
      .sort()
      .join('\n'),
  );
  return out;
}

describe('lighting golden', () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it('draws the same calls as before across the day', () => {
    const actual = dayLog();
    if (process.env.UPDATE_GOLDEN) writeFileSync(GOLDEN_FILE, JSON.stringify(actual, null, 1));
    expect(actual).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  });
});
