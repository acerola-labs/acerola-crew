/// <reference types="node" />
// Regression net for the screen-space overlay (bubbles, labels, room pills, sign texts). A fake 2D context records every
// call and property write; each frame's record is fingerprinted and compared with overlay.golden.json. Regenerate on purpose with
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/world/render/overlay.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { WorldOptions } from '../../api.module';
import type { Camera } from '../../camera/camera.module';
import type { Sim } from '../../sim/sim.module';
import { Overlay } from './overlay.component';
import type { Renderer } from '../renderer.component';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'overlay.golden.json');

/** Rounds numbers so float noise cannot hide a real change but formatting stays stable. */
function show(value: unknown): string {
  if (typeof value === 'number') return String(Math.round(value * 1e6) / 1e6);
  if (Array.isArray(value)) return `[${value.map(show).join(',')}]`;
  return String(value);
}

/** A recording 2D context: every method call and every property write goes into `log`. */
function fakeContext(log: string[]): CanvasRenderingContext2D {
  const state: Record<string, unknown> = {};
  const handler: ProxyHandler<object> = {
    get(_t, prop: string) {
      if (prop === 'measureText') return (text: string) => ({ width: text.length * 6.1 });
      if (prop in state) return state[prop];
      return (...args: unknown[]) => {
        log.push(`${prop}(${args.map(show).join(',')})`);
      };
    },
    set(_t, prop: string, value) {
      state[prop] = value;
      log.push(`${prop}=${show(value)}`);
      return true;
    },
  };
  return new Proxy({}, handler) as CanvasRenderingContext2D;
}

/** FNV-1a (32-bit) over a string. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

interface FakeChar {
  [key: string]: unknown;
}

function makeChar(id: string, over: FakeChar): FakeChar {
  return {
    id,
    mode: 'work',
    icon: '',
    tx: 3,
    ty: 4,
    roomId: 'r1',
    leaving: false,
    seated: false,
    dir: 'down',
    atSpot: null,
    bubbleText: '',
    bubbleUntil: 0,
    bubbleAt: 0,
    bubbleIcon: '',
    sayText: '',
    sayUntil: 0,
    sayAt: 0,
    shellSince: 0,
    shellEnteredAt: 0,
    shellLabel: 'npm test',
    shellText: '',
    shellTextKey: -1,
    activityChangedAt: 0,
    chatEmoji: '',
    chatUntil: 0,
    appearance: { lanyard: '#aa3322' },
    info: {
      name: `Agent ${id}`,
      kind: 'main',
      account: 'acc1',
      provider: 'claude',
      waitingFor: undefined,
      seed: 7,
      activity: { icon: '🔧', text: `Editing the file number ${id} with a long text that must be trimmed` },
    },
    ...over,
  };
}

function makeRoom(id: string, x: number, name: string, over: FakeChar = {}): FakeChar {
  return {
    id,
    present: true,
    ghost: false,
    layout: { rect: { x, y: 2, w: 14, h: 8 } },
    theme: { accent: '#44aaff' },
    info: { name },
    accounts: ['acc1', 'acc2'],
    activity: 'busy',
    lightOn: true,
    phase: 'ready',
    progress: () => 1,
    ...over,
  };
}

function makeWorld(): { sim: Sim; renderer: Renderer; chars: FakeChar[] } {
  const chars = [
    makeChar('a', {
      mode: 'wait',
      info: {
        name: 'Waiter',
        kind: 'main',
        account: 'acc1',
        provider: 'claude',
        waitingFor: 'precisa de você: approve it',
        seed: 3,
        activity: null,
      },
      activityChangedAt: 100,
    }),
    makeChar('b', { mode: 'shell', shellSince: 500, shellEnteredAt: 600, tx: 5 }),
    makeChar('c', {
      bubbleText: 'Done!',
      bubbleIcon: '📦',
      bubbleUntil: 3000,
      bubbleAt: 2000,
      tx: 20,
      info: { name: 'Sub', kind: 'sub', account: 'acc2', provider: 'codex', seed: 1, activity: null },
    }),
    makeChar('d', { sayText: '🎉 great work team', sayUntil: 3500, sayAt: 2200, tx: 21 }),
    makeChar('e', { activityChangedAt: 2800, tx: 22, seated: true, dir: 'down', atSpot: 'desk1' }),
    makeChar('f', { chatEmoji: '💬', chatUntil: 3200, dir: 'left', tx: 40 }),
    makeChar('g', { icon: 'storm', tx: 41, activityChangedAt: 100 }),
    makeChar('h', {
      mode: 'wait',
      tx: 5,
      info: { name: 'Overlap', kind: 'main', account: 'acc1', provider: 'codex', waitingFor: '', seed: 4, activity: null },
    }),
  ];
  const heads = new Map<string, unknown>();
  chars.forEach((c, i) => {
    const x = 60 + (i % 4) * 90;
    const y = 140 + Math.floor(i / 4) * 60;
    heads.set(c.id as string, { x: i === 7 ? 60 : x, y: i === 7 ? 140 : y, feetY: y + 24, visible: true, bx: 0, by: 0, bw: 10, bh: 10 });
  });
  const rooms = new Map<string, unknown>([
    ['r1', makeRoom('r1', 2, 'Alpha project with a rather long name')],
    ['r2', makeRoom('r2', 18, 'Beta', { activity: 'waiting', lightOn: false, accounts: ['acc2'] })],
    ['r3', makeRoom('r3', 34, 'Gamma', { activity: 'rest', accounts: [] })],
  ]);
  const areas = new Map<string, unknown>();
  for (const [id, room] of rooms) areas.set(id, { id, room, layout: (room as FakeChar).layout, sign: {} });
  areas.set('core:copa', { id: 'core:copa', room: null, layout: { rect: { x: 50, y: 2, w: 10, h: 8 } }, sign: {} });
  areas.set('core:recepcao', { id: 'core:recepcao', room: null, layout: { rect: { x: 62, y: 2, w: 10, h: 8 } }, sign: {} });
  const fx = { roomId: 'r2', kind: 'party', text: 'Merged!', agentId: 'a', key: 1, start: 0, end: 9000, cheered: new Set<string>() };
  const sim = {
    rooms,
    visit: false,
    visitor: chars[6],
    people: () => chars,
    spots: new Map([['desk1', { kind: 'desk' }]]),
    chars: new Map(chars.map((c) => [c.id, c])),
    accounts: new Map([
      ['acc1', { short: 'Work', color: '#d97757', name: 'Work' }],
      ['acc2', { short: 'Zed', color: '#2a3b4c', name: 'Zed', provider: 'codex' }],
    ]),
    roomFx: { active: new Map([['r2', fx]]), alarmOwner: (id: string) => id === 'b' },
    social: { floaters: [{ charId: 'a', at: 2000, until: 3000, text: '+🪙10', color: '#ffd24a' }] },
    now: 2500,
  } as unknown as Sim;
  const renderer = {
    heads,
    areas,
    signRect: (vis: { id: string }) => (vis.id === 'r3' ? null : { x: (vis.id === 'r1' ? 40 : 300) + 0, y: 20, w: 120, h: 20 }),
    signIsDark: (vis: { id: string }) => vis.id === 'r1',
  } as unknown as Renderer;
  return { sim, renderer, chars };
}

function makeCamera(zoom: number): Camera {
  return { dpr: 2, zoom, viewW: 900, viewH: 500, transform: () => ({ scale: zoom * 2, ox: 10, oy: 20 }) } as unknown as Camera;
}

interface Frame {
  zoom: number;
  now: number;
  bubbles: WorldOptions['bubbles'];
  showNames: boolean;
  sel: { agent: string | null; room: string | null; hover: string | null };
  outDpr?: number;
}

const FRAMES: Frame[] = [
  { zoom: 3, now: 2600, bubbles: 'important', showNames: true, sel: { agent: null, room: null, hover: null } },
  { zoom: 3, now: 2600, bubbles: 'all', showNames: false, sel: { agent: 'e', room: 'r1', hover: 'b' } },
  { zoom: 2, now: 2800, bubbles: 'all', showNames: true, sel: { agent: null, room: 'r2', hover: null } },
  { zoom: 1.2, now: 3100, bubbles: 'important', showNames: true, sel: { agent: 'a', room: null, hover: 'c' }, outDpr: 1 },
  { zoom: 1.2, now: 5100, bubbles: 'all', showNames: false, sel: { agent: null, room: null, hover: null } },
  { zoom: 0.5, now: 2600, bubbles: 'all', showNames: true, sel: { agent: 'b', room: null, hover: null } },
  { zoom: 0.5, now: 7000, bubbles: 'none', showNames: true, sel: { agent: null, room: null, hover: 'f' } },
  { zoom: 1.0, now: 2650, bubbles: 'important', showNames: true, sel: { agent: null, room: null, hover: null } },
];

function recordFrames(): string[] {
  const world = makeWorld();
  const hashes: string[] = [];
  for (const frame of FRAMES) {
    const log: string[] = [];
    const ctx = fakeContext(log);
    const camera = makeCamera(frame.zoom);
    const overlay = new Overlay(ctx, world.sim, world.renderer, camera);
    const opts = { bubbles: frame.bubbles, showNames: frame.showNames } as WorldOptions;
    overlay.draw(frame.now, opts, frame.sel, frame.outDpr ?? camera.dpr);
    hashes.push(`${fnv(log.join('\n'))}:${log.length}`);
  }
  // a second pass on ONE overlay instance exercises the object pools and caches
  const log: string[] = [];
  const camera = makeCamera(2);
  const overlay = new Overlay(fakeContext(log), world.sim, world.renderer, camera);
  for (const frame of FRAMES) overlay.draw(frame.now, { bubbles: frame.bubbles, showNames: frame.showNames } as WorldOptions, frame.sel);
  hashes.push(`${fnv(log.join('\n'))}:${log.length}`);
  return hashes;
}

describe('overlay: golden draw-call fingerprints', () => {
  it('draws exactly the same calls as when the net was recorded', () => {
    const current = recordFrames();
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  });

  it('actually draws something (the fixture is not empty)', () => {
    for (const entry of recordFrames()) expect(Number(entry.split(':')[1])).toBeGreaterThan(30);
  });
});
