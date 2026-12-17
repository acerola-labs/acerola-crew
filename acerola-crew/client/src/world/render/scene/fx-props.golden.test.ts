/// <reference types='node' />
// Regression net for scene.component, github-fx.component and props.component. A recording fake canvas hashes every drawing
// call (and, for nested canvases, their own drawing), so a refactor must reproduce the exact same sequence. Regenerate on
// purpose with:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/world/render/scene-fx-props.golden.test.ts
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ArtModule } from '../../../art/api.type';
import type { AreaLayout, ExteriorProp } from '../../layout/types.type';
import type { SeasonalTheme } from '../../api.module';
import type { WorldAssets } from '../../assets.util';
import type { RoomFx } from '../../sim/github.module';
import type { Sim } from '../../sim/sim.module';
import type { HeadInfo } from '../renderer.component';
import * as fx from '../github/fx/fx.component';
import * as props from '../props/props.component';
import * as scene from './scene.component';
import { pickWallArt } from './wall-art.component';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'scene-fx-props.golden.json');
const sha = (text: string): string => createHash('sha1').update(text).digest('hex').slice(0, 12);

interface FakeCanvas {
  width: number;
  height: number;
  log: string[];
  opaque?: boolean;
  getContext: () => unknown;
}

const STATE_KEYS = new Set([
  'fillStyle',
  'strokeStyle',
  'globalAlpha',
  'font',
  'textAlign',
  'textBaseline',
  'globalCompositeOperation',
  'imageSmoothingEnabled',
  'lineWidth',
]);

function canvasHash(canvas: FakeCanvas): string {
  return sha(`${canvas.width}x${canvas.height}\n${canvas.log.join('\n')}`);
}

function show(value: unknown): string {
  if (value && typeof value === 'object') {
    const object = value as { log?: string[]; stops?: string[]; tag?: string };
    if (object.log) return `canvas#${canvasHash(value as FakeCanvas)}`;
    if (object.stops) return `grad[${object.stops.join(';')}]`;
    if (object.tag) return object.tag;
    return JSON.stringify(value);
  }
  return String(value);
}

function fakeContext(canvas: FakeCanvas): unknown {
  const state: Record<string, unknown> = {};
  const record = (line: string) => canvas.log.push(line);
  const methods = (name: string) => {
    if (name === 'getImageData') {
      return (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4);
        if (canvas.opaque) for (let y = 1; y < h - 2; y++) for (let x = 2; x < w - 1; x++) data[(y * w + x) * 4 + 3] = 255;
        return { data, width: w, height: h };
      };
    }
    if (name === 'createRadialGradient') {
      return (...args: unknown[]) => {
        const gradient = { stops: [`radial ${args.join(',')}`], addColorStop: (o: number, c: string) => gradient.stops.push(`${o}=${c}`) };
        return gradient;
      };
    }
    if (name === 'putImageData')
      return (image: { data: Uint8ClampedArray }) => record(`put ${createHash('sha1').update(image.data).digest('hex')}`);
    return (...args: unknown[]) => record(`${name} ${args.map(show).join(' ')}`);
  };
  return new Proxy(state, {
    get: (target, key: string) => (STATE_KEYS.has(key) ? target[key] : methods(key)),
    set: (target, key: string, value) => {
      target[key] = value;
      if (STATE_KEYS.has(key)) record(`set ${key}=${show(value)}`);
      return true;
    },
  });
}

function makeFakeCanvas(opaque = false): FakeCanvas {
  const canvas: FakeCanvas = { width: 0, height: 0, log: [], opaque, getContext: () => context };
  const context = fakeContext(canvas);
  return canvas;
}

const asContext = (canvas: FakeCanvas) => canvas.getContext() as CanvasRenderingContext2D;
let seed = 1;
const nextRandom = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
let reduced = false;

beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => makeFakeCanvas() });
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced;
    },
  }));
});

const GOLDEN: Record<string, string> = existsGolden() ? (JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as Record<string, string>) : {};
function existsGolden(): boolean {
  try {
    readFileSync(GOLDEN_FILE);
    return true;
  } catch {
    return false;
  }
}
const recorded: Record<string, string> = {};
function check(name: string, value: string): void {
  recorded[name] = value;
  if (!process.env.UPDATE_GOLDEN) expect(value, name).toBe(GOLDEN[name]);
}

describe('props golden', () => {
  it('draws every exterior prop the same', () => {
    const kinds: ExteriorProp['kind'][] = [
      'tree',
      'pine',
      'bush',
      'flowers',
      'lamp',
      'bench',
      'rock',
      'hedge',
      'parasol',
      'totem',
      'paving',
    ];
    const themes: SeasonalTheme[] = ['none', 'christmas', 'halloween'];
    const lines: string[] = [];
    for (const theme of themes)
      for (const kind of kinds)
        for (let s = 0; s < 8; s++) {
          const sprite = props.propSprite({ kind, x: 0, y: 0, seed: s }, theme);
          lines.push(`${theme}:${kind}:${s} ${canvasHash(sprite.canvas as unknown as FakeCanvas)} ${sprite.ax},${sprite.ay}`);
        }
    check('props.exterior', sha(lines.join('\n')));
  });
  it('draws cars, shadow and glows the same', () => {
    const lines: string[] = [];
    for (let v = 0; v < 8; v++)
      for (const flip of [false, true]) lines.push(canvasHash(props.carSprite(v, flip).canvas as unknown as FakeCanvas));
    lines.push(canvasHash(props.shadowSprite().canvas as unknown as FakeCanvas));
    for (const color of ['#ffe9a8', '#ff8844', '#00aaff'])
      for (const size of [undefined, 32]) lines.push(canvasHash(props.glowSprite(color, size) as unknown as FakeCanvas));
    check('props.misc', sha(lines.join('\n')));
  });
});

function makeFx(kind: 'party' | 'alarm', roomId: string, agentId?: string): RoomFx {
  return {
    roomId,
    kind,
    text: kind === 'party' ? 'PR #12 mergeado!' : 'CI falhou (main)',
    agentId,
    key: 1,
    start: 1000,
    end: 6000,
    cheered: new Set(),
  };
}

function makeSim(): Sim {
  const room = (x: number, present = true) => ({ present, phase: 'open', layout: { rect: { x, y: 2, w: 8, h: 7 } } });
  const rooms = new Map<string, unknown>([
    ['a', room(2)],
    ['b', room(12)],
    ['c', room(40)],
    ['d', room(22, false)],
  ]);
  const active = new Map<string, RoomFx>([
    ['a', makeFx('alarm', 'a', 'agent1')],
    ['b', makeFx('party', 'b')],
    ['c', makeFx('alarm', 'c')],
    ['d', makeFx('party', 'd')],
  ]);
  return { rooms, roomFx: { active } } as unknown as Sim;
}

describe('github-fx golden', () => {
  it('fades and beacon helpers', () => {
    const lines: string[] = [];
    for (let now = 900; now < 6800; now += 137) lines.push(fx.fxFade({ start: 1000, end: 6000 }, now).toString());
    for (let ph = -2; ph < 2; ph += 0.0625) lines.push(`${fx.beaconFrame(ph)} ${fx.beaconFacing(ph)}`);
    check('fx.helpers', sha(lines.join('\n')));
  });
  it('renders floor, confetti and lights', () => {
    const heads = new Map<string, HeadInfo>([['agent1', { x: 40, y: 60, visible: true } as HeadInfo]]);
    const originalRandom = Math.random;
    for (const still of [false, true]) {
      reduced = still;
      seed = 7;
      Math.random = nextRandom;
      const renderer = new fx.RoomFxRenderer();
      const sim = makeSim();
      const canvas = makeFakeCanvas();
      const ctx = asContext(canvas);
      const confetti: string[] = [];
      const particles = { confettiFall: (...args: number[]) => confetti.push(args.join(',')) };
      const view = { x0: 0, y0: 0, x1: 400, y1: 300 };
      for (let now = 1000; now < 7000; now += 250) {
        renderer.drawFloor(ctx, sim, now, view);
        renderer.emit(particles as never, sim, now, 0.05, view);
        renderer.drawLights(ctx, sim, heads, now, view);
      }
      sim.roomFx.active.clear();
      renderer.emit(particles as never, sim, 7000, 0.05, view);
      check(`fx.world.${still}`, sha(`${canvasHash(canvas)}\n${confetti.join('\n')}`));
    }
    Math.random = originalRandom;
    reduced = false;
  });
  it('renders banners', () => {
    const fit = (_font: string, text: string, maxW: number) => (maxW < 100 ? '…' : text.slice(0, Math.floor(maxW / 6)));
    const measure = (_font: string, text: string) => text.length * 6.5;
    for (const still of [false, true]) {
      reduced = still;
      const canvas = makeFakeCanvas();
      const ctx = asContext(canvas);
      const rects: string[] = [];
      for (const kind of ['party', 'alarm'] as const)
        for (const maxW of [30, 80, 140, 400])
          for (let now = 900; now < 6800; now += 410)
            rects.push(JSON.stringify(fx.drawFxBanner(ctx, makeFx(kind, 'a'), 200, 20, maxW, now, fit, measure)));
      check(`fx.banner.${still}`, sha(`${canvasHash(canvas)}\n${rects.join('\n')}`));
    }
    reduced = false;
  });
});

function makeArt(): ArtModule {
  const draw =
    (name: string) =>
    (ctx: CanvasRenderingContext2D, ...args: unknown[]) => {
      (ctx as unknown as { fillRect: (...a: unknown[]) => void }).fillRect(...args.slice(0, 4).map((a) => (typeof a === 'number' ? a : 0)));
      (ctx as unknown as { fillText: (...a: unknown[]) => void }).fillText(name, JSON.stringify(args.slice(4)), 0);
    };
  return {
    drawFloor: (ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, w: number, h: number, o: unknown) =>
      draw(`floor:${kind}`)(ctx, x, y, w, h, o),
    drawRug: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string, s: number) =>
      draw('rug')(ctx, x, y, w, h, c, s),
    drawWallFace: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, st: unknown, o: unknown) =>
      draw('face')(ctx, x, y, w, 32, st, o),
    drawSouthWall: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, st: unknown, o: unknown) =>
      draw('south')(ctx, x, y, w, 16, st, o),
    drawWallTop: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, st: unknown) =>
      draw('cap')(ctx, x, y, w, h, st),
    furnitureSprites: (kind: string, variant: string | undefined, state: number | undefined, o?: { seed?: number }) => {
      if (kind === 'broken') throw new Error('x');
      if (kind === 'empty') return {};
      const canvas = makeFakeCanvas(true);
      canvas.width = 20 + ((o?.seed ?? 0) % 5);
      canvas.height = 24;
      canvas.log.push(`sprite ${kind} ${variant} ${state} ${o?.seed}`);
      return {
        base: {
          canvas,
          ax: 10,
          ay: 22,
          rects: kind === 'painting' && variant === 'rect' ? { art: { x: 3, y: 3, w: 12, h: 10 } } : undefined,
        },
      };
    },
  } as unknown as ArtModule;
}

function makeLayout(): AreaLayout {
  const style = { base: '#ccd', trim: '#aab' };
  const wall = (kind: string, x: number, extra: object = {}) => ({ kind, x, y: 64, w: 48, h: 16, style, ...extra });
  const item = (id: string, kind: string, on: 'face' | 'south', variant?: string) => ({
    id,
    kind,
    variant,
    cx: 40 + id.length * 9,
    baseY: 96,
    on,
    order: 0.5,
  });
  return {
    id: 'area1',
    kind: 'project',
    rect: { x: 3, y: 4, w: 9, h: 7 },
    floors: [
      { kind: 'wood', x: 48, y: 64, w: 144, h: 112, seed: 3, tint: '#aa8855' },
      { kind: 'tile', x: 48, y: 64, w: 16, h: 16, seed: 4 },
    ],
    rugs: [{ x: 64, y: 96, w: 48, h: 32, color: '#c33344', seed: 9 }],
    walls: [
      wall('cap', 0),
      wall('south', 48, { doorways: [{ x: 60, w: 16 }] }),
      wall('face', 96, { doorways: [{ x: 100, w: 16 }] }),
      wall('face', 150),
    ],
    wallItems: [
      item('w1', 'window', 'face'),
      item('w2', 'sign', 'face'),
      item('w3', 'painting', 'face', 'wide'),
      item('w4', 'painting', 'face', 'rect'),
      item('w5', 'poster', 'face', 'code'),
      item('w6', 'poster', 'south', 'coffee'),
      item('w7', 'shelf_wall', 'south'),
      item('w8', 'broken', 'face'),
      item('w9', 'empty', 'face'),
    ],
    furniture: [
      { id: 'f1', kind: 'desk', tx: 5, ty: 6, order: 0.2 },
      { id: 'f2', kind: 'bookshelf', variant: 'v', tx: 7, ty: 5, dx: 3, dy: -2, order: 0.4 },
    ],
    spots: [{ id: 'spot1', deskId: 'f1' }, { id: 'spot2' }],
    walkable: [],
    floorTint: '#3366cc',
  } as unknown as AreaLayout;
}

function makeAssets(): WorldAssets {
  const img = (tag: string) => ({ tag }) as unknown as HTMLImageElement;
  const asset = (id: string, kind: 'painting' | 'poster', tiles: number, w: number, h: number, variant?: string, framed?: boolean) => ({
    id,
    kind,
    tiles,
    w,
    h,
    variant,
    img: img(id),
    framed: framed ? { img: img(`${id}-framed`), w: w + 2, h: h + 2 } : undefined,
  });
  return {
    wallArt: [
      asset('p2', 'painting', 2, 24, 18, undefined, true),
      asset('p2raw', 'painting', 2, 28, 20),
      asset('p4', 'painting', 4, 40, 18),
      asset('po1', 'poster', 1, 12, 18, 'code'),
      asset('po2', 'poster', 1, 12, 18, 'coffee'),
    ],
  } as unknown as WorldAssets;
}

describe('scene golden', () => {
  it('builds the area visuals for every theme and asset mode', () => {
    const art = makeArt();
    const lines: string[] = [];
    for (const theme of ['none', 'christmas', 'halloween'] as const)
      for (const assets of [null, makeAssets()]) {
        const vis = scene.buildAreaVis(art, makeLayout(), undefined, assets, theme);
        const { floor, walls, furniture, wallItems, sign, px, version } = vis;
        lines.push(
          JSON.stringify({ px, version, furniture, wallItems, sign }),
          canvasHash(floor as unknown as FakeCanvas),
          canvasHash(walls as unknown as FakeCanvas),
          `${floor.width}x${floor.height} ${walls.width}x${walls.height}`,
        );
      }
    check('scene.areaVis', sha(lines.join('\n')));
  });
  it('resolves sprites, bounds and origins the same', () => {
    const art = makeArt();
    const lines: string[] = [];
    const vis = scene.buildAreaVis(art, makeLayout(), undefined, null, 'none');
    for (const f of vis.furniture) {
      for (let state = 0; state < 2; state++) lines.push(JSON.stringify(scene.furnitureSprites(art, f, state)?.base.ax));
      lines.push(JSON.stringify(scene.furnitureSprites(art, f, 0) === scene.furnitureSprites(art, f, 0)));
    }
    const broken = { kind: 'broken' as const, seed: 1, states: [] };
    lines.push(
      String(scene.furnitureSprites(art, broken as never, 0)),
      String(scene.furnitureSprites(art, { ...broken, kind: 'empty' as never, states: [] })),
    );
    for (const kind of ['window', 'broken', 'empty'] as const)
      lines.push(String(scene.wallSprites(art, kind as never, undefined, 0, 3)?.base.ay));
    for (const item of [...vis.wallItems, ...(vis.sign ? [vis.sign] : [])]) {
      const sprite = scene.wallSprites(art, item.kind, item.variant, 0, item.seed);
      if (sprite)
        lines.push(JSON.stringify(scene.wallItemOrigin(item, sprite.base)), JSON.stringify(scene.opaqueBounds(sprite.base.canvas)));
      for (const on of ['face', 'south'] as const)
        if (sprite) lines.push(JSON.stringify(scene.wallItemOrigin({ ...item, on }, sprite.base)));
    }
    const assets = makeAssets();
    for (const kind of ['painting', 'poster'] as const)
      for (const tiles of [1, 2, 4])
        for (const variant of [undefined, 'code', 'coffee', 'zzz'])
          for (const s of [0, 1, 5, -3]) lines.push(String(pickWallArt({ assets, kind, tiles, variant, seed: s })?.id));
    lines.push(String(pickWallArt({ assets: null, kind: 'poster', tiles: 1, variant: undefined, seed: 0 })), String(scene.WALL_MARGIN));
    check('scene.helpers', sha(lines.join('\n')));
  });
  it('paints the shell and builds wall visuals', () => {
    const art = makeArt();
    const layout = makeLayout();
    const canvas = makeFakeCanvas();
    scene.paintShell(art, asContext(canvas), layout.floors, layout.walls);
    const throwing = {
      ...art,
      drawFloor: () => {
        throw new Error('x');
      },
      drawWallFace: () => {
        throw new Error('x');
      },
      drawSouthWall: () => {
        throw new Error('x');
      },
      drawWallTop: () => {
        throw new Error('x');
      },
    } as unknown as ArtModule;
    const canvas2 = makeFakeCanvas();
    scene.paintShell(throwing, asContext(canvas2), layout.floors, layout.walls);
    const wallVis = scene.toWallVis(layout.wallItems[0], 'area1');
    const built = scene.buildAreaVis(throwing, layout, undefined, null, 'none');
    check(
      'scene.shell',
      sha(
        `${canvasHash(canvas)}\n${canvasHash(canvas2)}\n${JSON.stringify(wallVis)}\n${canvasHash(built.floor as unknown as FakeCanvas)}\n${canvasHash(built.walls as unknown as FakeCanvas)}`,
      ),
    );
  });
});

describe('golden file', () => {
  it('is written on demand', () => {
    if (process.env.UPDATE_GOLDEN) writeFileSync(GOLDEN_FILE, `${JSON.stringify(recorded, null, 2)}\n`);
    expect(Object.keys(recorded).length).toBeGreaterThan(0);
  });
});
