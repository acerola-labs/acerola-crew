/// <reference types="node" />
// Regression net for the world renderer. The real art module and a real simulation (fixed seed) run behind a fake 2D context that
// records every call (name and arguments, offscreen canvases identified by the hash of what was drawn on them); each frame is
// fingerprinted and compared with renderer.golden.json. A refactor must leave every fingerprint untouched. When the drawing
// changes ON PURPOSE, regenerate the file and review the new look:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/world/render/renderer.golden.test.ts
//
// Set GOLDEN_DUMP=<dir> to write the full call log of every scenario there (for diffing two runs).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../../../shared/hash.util';
import type { AgentInfo, OfficeSnapshot, RoomInfo, ShellJob } from '../../../../shared/types.type';
import * as artModule from '../../art/art.module';
import type { ArtModule } from '../../art/api.type';
import { DEFAULT_WORLD_OPTIONS, type SeasonalTheme } from '../api.module';
import { Camera } from '../camera/camera.module';
import { Sim } from '../sim/sim.module';
import { Renderer } from './renderer.component';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'renderer.golden.json');
const T0 = 1_700_000_000_000;
const STEP = 1 / 15;
const VIEW_W = 640;
const VIEW_H = 400;

// ------------------------------------------------------------------------------------------ fake canvas

let logSink: string[] | null = null;
let canvasCount = 0;

/** FNV-1a (32-bit) step over a string. */
function mixText(hash: number, text: string): number {
  let h = hash;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

interface FakeCanvas {
  id: number;
  width: number;
  height: number;
  hash: number;
  pixels: Uint8ClampedArray | null;
  getContext(kind: string): unknown;
}

const isCanvas = (v: unknown): v is FakeCanvas => typeof v === 'object' && v !== null && 'hash' in v && 'pixels' in v;

/** Stable text for one call argument. */
function show(v: unknown): string {
  if (isCanvas(v)) return `cv${v.width}x${v.height}#${v.hash.toString(16)}`;
  if (typeof v === 'object' && v !== null && 'desc' in v) return String((v as { desc: string }).desc);
  if (v instanceof Uint8ClampedArray) return `bytes${v.length}#${mixText(0x811c9dc5, v.join(',')).toString(16)}`;
  // Trigonometry and powers may differ in the last digit between Node versions and platforms: round before comparing.
  if (typeof v === 'number' && Number.isFinite(v)) return String(Number(v.toFixed(6)));
  return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
}

function gradient(kind: string, args: unknown[]): { desc: string; addColorStop(at: number, color: string): void } {
  const g = {
    desc: `${kind}(${args.map(show).join(',')})`,
    addColorStop(at: number, color: string) {
      g.desc += `[${at}:${color}]`;
    },
  };
  return g;
}

/** Pseudo pixels for a canvas whose content is not a plain copy of an image (deterministic from its history). */
function syntheticPixels(canvas: FakeCanvas, w: number, h: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? ((canvas.hash + i * 7) % 5 === 0 ? 0 : 255) : (canvas.hash + i * 31) & 255;
  return data;
}

function makeContext(canvas: FakeCanvas): unknown {
  const state: Record<string, unknown> = {
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    fillStyle: '#000',
    strokeStyle: '#000',
    globalCompositeOperation: 'source-over',
  };
  const record = (line: string) => {
    canvas.hash = mixText(canvas.hash, line);
    logSink?.push(`${canvas.id}: ${line}`);
  };
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    getImageData: (sx, sy, w, h) => {
      const width = Number(w);
      const height = Number(h);
      const whole = canvas.pixels && Number(sx) === 0 && Number(sy) === 0 && width === canvas.width && height === canvas.height;
      record(`getImageData ${sx},${sy},${w},${h}`);
      return { data: whole ? new Uint8ClampedArray(canvas.pixels!) : syntheticPixels(canvas, width, height), width, height };
    },
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Number(w) * Number(h) * 4), width: w, height: h }),
    putImageData: (image, dx, dy) => {
      const img = image as { data: Uint8ClampedArray; width: number; height: number };
      record(`putImageData ${show(img.data)} ${img.width}x${img.height} ${dx},${dy}`);
      if (Number(dx) === 0 && Number(dy) === 0 && img.width === canvas.width && img.height === canvas.height)
        canvas.pixels = new Uint8ClampedArray(img.data);
      else canvas.pixels = null;
    },
    createPattern: (source, repeat) => ({ desc: `pattern(${show(source)},${repeat})` }),
    createLinearGradient: (...args) => gradient('linear', args),
    createRadialGradient: (...args) => gradient('radial', args),
    measureText: (text) => ({ width: String(text).length * 5 }),
  };
  return new Proxy(state, {
    get(target, prop: string) {
      if (prop === 'canvas') return canvas;
      if (prop in methods) return methods[prop];
      if (prop in target) return target[prop];
      return (...args: unknown[]) =>
        record(
          `${prop}(${args.map(show).join(',')})@${show(target.fillStyle)}|${show(target.globalAlpha)}|${show(target.globalCompositeOperation)}`,
        );
    },
    set(target, prop: string, value) {
      target[prop] = value;
      record(`set ${prop}=${show(value)}`);
      return true;
    },
  });
}

function fakeCanvas(): FakeCanvas {
  let context: unknown = null;
  const canvas: FakeCanvas = {
    id: canvasCount++,
    width: 300,
    height: 150,
    hash: 0x811c9dc5,
    pixels: null,
    getContext: () => (context ??= makeContext(canvas)),
  };
  return canvas;
}

// ------------------------------------------------------------------------------------------ world

function room(id: string, slot: number): RoomInfo {
  return { id, name: id.replace('/', ''), path: id, slot, seed: slot * 99 + 7, createdAt: T0 };
}

function shell(age: number, id: string): ShellJob {
  return { id, label: `Command ${id}`, startedAt: T0 - age, background: true, kind: 'shell' };
}

const MINUTE = 60_000;

function agent(id: string, roomId: string, status: AgentInfo['status'], extra: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id,
    kind: 'main',
    roomId,
    name: id,
    look: id.length % 2 ? 'f' : 'm',
    role: 'Main agent',
    sessionId: `s-${id}`,
    account: '.claude',
    status,
    recent: [],
    tasks: [],
    startedAt: T0,
    lastEventAt: T0,
    statusSince: T0,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: id.length * 1234567 + id.charCodeAt(0),
    ...extra,
  };
}

function snapshot(rooms: RoomInfo[], agents: AgentInfo[], rev: number): OfficeSnapshot {
  return {
    rev,
    serverTime: T0,
    rooms,
    agents,
    accounts: [{ id: '.claude', short: 'C', name: 'Account', color: '#f08a3c', configDir: '~/.claude', sessions: 1, usageStatus: 'ok' }],
    meta: { demo: true, sources: [], startedAt: T0, version: 't' },
  };
}

const ROOMS = [room('/a', 0), room('/b', 1), room('/c', 2), room('/d', 5)];
const AGENTS = [
  agent('ana', '/a', 'working'),
  agent('bia', '/a', 'waiting', { waitingFor: 'approve' }),
  agent('caio', '/a', 'idle'),
  agent('davi', '/b', 'idle'),
  agent('eva', '/b', 'idle'),
  agent('fabio', '/b', 'shell', { shells: [shell(2 * MINUTE, 'f1')], statusSince: T0 - 2 * MINUTE }),
  agent('gil', '/c', 'shell', { shells: [shell(12 * MINUTE, 'g1'), shell(MINUTE, 'g2')], statusSince: T0 - 12 * MINUTE }),
  agent('hugo', '/c', 'shell', { shells: [shell(40 * MINUTE, 'h1')], statusSince: T0 - 40 * MINUTE }),
  agent('iris', '/c', 'working'),
  agent('joao', '/d', 'idle'),
  agent('kleber', '/d', 'idle'),
  agent('lara', '/d', 'working'),
];

interface Scenario {
  label: string;
  theme: SeasonalTheme;
  hour: number | null;
  /** Camera centre and zoom per sampled frame. */
  cameras: { x: number; y: number; zoom: number }[];
  /** Sampled frames: render every N sim steps. */
  every: number;
  steps: number;
  selectAgent: string | null;
  hover: string | null;
  /** Snapshots applied at a given step (a room arriving, another one leaving). */
  changes: { step: number; rooms: RoomInfo[]; agents: AgentInfo[] }[];
  /** Steps rendered besides the regular cadence (to catch the build and dismantle animations). */
  extra: number[];
  /** Room put in the dark, and the step range where a staged ping-pong match is added to the social state. */
  darkRoom: string | null;
  pong: [number, number] | null;
}

const LATE_ROOMS = [...ROOMS, room('/e', 3)];
const LATE_AGENTS = [...AGENTS, agent('mia', '/e', 'working'), agent('noa', '/e', 'idle')];
const ARRIVAL = { step: 500, rooms: LATE_ROOMS, agents: LATE_AGENTS };
const DEPARTURE = {
  step: 1700,
  rooms: LATE_ROOMS.filter((r) => r.id !== '/c'),
  agents: LATE_AGENTS.filter((a) => a.roomId !== '/c'),
};
const ANIMATION_STEPS = [515, 545, 590, 650, 1715, 1745, 1790, 1850];

const SCENARIOS: Scenario[] = [
  {
    label: 'day-none',
    theme: 'none',
    hour: 12,
    cameras: [
      { x: 400, y: 250, zoom: 1 },
      { x: 650, y: 130, zoom: 2 },
      { x: 600, y: 340, zoom: 2 },
      { x: 300, y: 200, zoom: 1.5 },
      { x: 100, y: 100, zoom: 2.5 },
      { x: 940, y: 110, zoom: 2.5 },
      { x: 940, y: 360, zoom: 2 },
    ],
    every: 60,
    steps: 3600,
    selectAgent: 'ana',
    hover: 'bia',
    changes: [ARRIVAL, DEPARTURE],
    extra: ANIMATION_STEPS,
    darkRoom: '/d',
    pong: [900, 1300],
  },
  {
    label: 'night-none',
    theme: 'none',
    hour: 22.5,
    cameras: [
      { x: 400, y: 250, zoom: 1 },
      { x: 650, y: 130, zoom: 2 },
      { x: 600, y: 340, zoom: 2 },
      { x: 940, y: 110, zoom: 2.5 },
    ],
    every: 75,
    steps: 3000,
    selectAgent: null,
    hover: 'caio',
    changes: [ARRIVAL, DEPARTURE],
    extra: ANIMATION_STEPS,
    darkRoom: '/a',
    pong: [1500, 1900],
  },
  {
    label: 'dusk-christmas',
    theme: 'christmas',
    hour: 18.3,
    cameras: [
      { x: 400, y: 250, zoom: 1 },
      { x: 640, y: 200, zoom: 2.5 },
      { x: 300, y: 200, zoom: 1.5 },
      { x: 940, y: 110, zoom: 2 },
    ],
    every: 60,
    steps: 2400,
    selectAgent: 'gil',
    hover: null,
    changes: [{ ...ARRIVAL, step: 300 }],
    extra: [315, 345, 390, 450],
    darkRoom: null,
    pong: [600, 1000],
  },
  {
    label: 'night-halloween',
    theme: 'halloween',
    hour: 3,
    cameras: [
      { x: 400, y: 250, zoom: 1 },
      { x: 600, y: 340, zoom: 2 },
      { x: 650, y: 130, zoom: 2 },
      { x: 940, y: 110, zoom: 2.5 },
    ],
    every: 60,
    steps: 2400,
    selectAgent: null,
    hover: null,
    changes: [],
    extra: [],
    darkRoom: '/b',
    pong: null,
  },
];

/** Puts a room in the dark and adds a ping-pong match for one frame (the simulation rarely reaches them in a short run); returns the undo. */
function stageSocialState(sim: Sim, scenario: Scenario, step: number): () => void {
  const dark = scenario.darkRoom ? sim.rooms.get(scenario.darkRoom) : undefined;
  const wasLit = dark?.lightOn;
  if (dark) dark.lightOn = false;
  const [from, to] = scenario.pong ?? [0, -1];
  const members = ['caio', 'davi'].map((id) => ({ id, role: 'player', left: false }));
  const match = { kind: 'pingpong', phase: 'run', startAt: T0, members } as unknown as Parameters<typeof sim.social.gatherings.add>[0];
  if (step >= from && step <= to) sim.social.gatherings.add(match);
  return () => {
    sim.social.gatherings.delete(match);
    if (dark) dark.lightOn = wasLit ?? true;
  };
}

/** Plays one scenario and returns the fingerprint of every sampled frame plus the call log lines when dumping. */
function playScenario(scenario: Scenario): { hashes: string[]; log: string[] } {
  const random = mulberry32(12345);
  vi.spyOn(Math, 'random').mockImplementation(random);
  canvasCount = 0;
  const log: string[] = [];
  const art: ArtModule = artModule;
  const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'lively' }));
  const camera = new Camera();
  camera.setView(VIEW_W, VIEW_H, 1);
  const canvas = fakeCanvas();
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  let now = T0;
  const renderer = new Renderer(canvas as unknown as HTMLCanvasElement, art, sim, camera);
  renderer.clock = () => now;
  renderer.hourOverride = scenario.hour;
  sim.applySnapshot(snapshot(ROOMS, AGENTS, 1), now);
  const hashes: string[] = [];
  const options = { ...DEFAULT_WORLD_OPTIONS, liveliness: 'lively' as const };
  let sample = 0;
  for (let step = 0; step < scenario.steps; step++) {
    now += STEP * 1000;
    const change = scenario.changes.find((candidate) => candidate.step === step);
    if (change) sim.applySnapshot(snapshot(change.rooms, change.agents, 2 + step), now);
    sim.update(STEP, now);
    if (step % scenario.every !== 0 && !scenario.extra.includes(step)) continue;
    const view = scenario.cameras[sample++ % scenario.cameras.length];
    camera.x = view.x;
    camera.y = view.y;
    camera.zoom = view.zoom;
    const staged = stageSocialState(sim, scenario, step);
    logSink = log;
    log.push(`--- frame ${step}`);
    const before = log.length;
    renderer.sync(scenario.theme);
    renderer.frame(now, STEP, options, { agent: scenario.selectAgent, room: null, hover: scenario.hover });
    staged();
    const facts = JSON.stringify({
      motion: renderer.motion,
      night: renderer.night,
      cars: renderer.cars.map((car) => [car.x, car.y, car.dir, car.variant]),
      heads: [...renderer.heads].map(([id, head]) => [id, head]),
      desks: [...renderer.areas.values()].flatMap((vis) =>
        vis.furniture.filter((f) => f.kind === 'desk').map((f) => renderer.deskScreen(f, vis)),
      ),
      signs: [...renderer.areas.values()].map((vis) => [vis.id, renderer.signRect(vis), renderer.signIsDark(vis)]),
      painting: renderer.paintingRect('core:recepcao'),
    });
    log.push(`facts ${facts}`);
    hashes.push(
      `${log.length - before}:${mixText(mixText(0x811c9dc5, log.slice(before).join('\n')), canvas.hash.toString()).toString(16)}`,
    );
    logSink = null;
    renderer.pruneHeads();
  }
  vi.restoreAllMocks();
  return { hashes, log };
}

describe('world renderer: golden fingerprints', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: () => fakeCanvas() });
    vi.stubGlobal(
      'ImageData',
      class {
        constructor(
          public data: Uint8ClampedArray,
          public width: number,
          public height: number,
        ) {}
      },
    );
  });
  afterAll(() => vi.unstubAllGlobals());

  it('has not changed a single drawing call of any sampled frame', () => {
    const current: Record<string, string[]> = {};
    for (const scenario of SCENARIOS) {
      const { hashes, log } = playScenario(scenario);
      current[scenario.label] = hashes;
      if (process.env.GOLDEN_DUMP) {
        mkdirSync(process.env.GOLDEN_DUMP, { recursive: true });
        writeFileSync(join(process.env.GOLDEN_DUMP, `${scenario.label}.log`), log.join('\n'));
      }
    }
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current, null, 1)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  }, 300_000);
});
