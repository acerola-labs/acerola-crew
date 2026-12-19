// Regression net of the timelapse player: its DOM, the chart drawing calls, the clock, the playback and every control
// are driven on a fake DOM against a fake server, and everything observable is recorded. All times are built in local
// time (as the player shows local clocks), so the transcript does not depend on the time zone. Re-record with
// UPDATE_GOLDEN=1 only when a behavior change is intended.
import { afterEach, beforeEach, describe, it, vi } from 'vitest';

// Before the imports: the formatters the UI uses read the time zone when their module loads.
vi.hoisted(() => {
  process.env.TZ = 'UTC';
});
import type { UiContext } from '../context.type';
import { FakeElement, installFakeDom, makeEvent, serialize, type FakeDomHandle } from '../fake/part-dom.util';
import { expectGolden } from '../golden-file.util';
import { TimelapsePlayer } from './timelapse.component';

const NOW = new Date(2026, 9, 8, 12, 0, 0).getTime();
const MINUTE = 60_000;

let dom: FakeDomHandle;
let log: string[];
let observers: Array<() => void>;
let fetches: Array<{ status: number; body: string } | 'fail'>;

const at = (day: number, hour: number, minute = 0): number => new Date(2026, 9, day, hour, minute).getTime();

function agent(id: string, status: string, since: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    kind: 'main',
    roomId: 'room1',
    name: id,
    look: 'f',
    role: 'dev',
    account: 'acc',
    status,
    statusSince: since,
    startedAt: since,
    seed: 7,
    ...extra,
  };
}

/** One recorded day: a keyframe, status changes for real and demo agents, a long silence and an end mark. */
function dayRecords(day: number, withDemo: boolean): string {
  const start = at(day, 9);
  const room = { id: 'room1', name: 'Room', path: '/p', slot: 0, seed: 1, createdAt: start };
  const agents = [agent('a1', 'idle', start), agent('a2', 'working', start)];
  if (withDemo) agents.push(agent('demo:x', 'working', start, { demo: true }));
  const records = [
    { t: 'k', at: start, v: 1, every: 5 * MINUTE, rooms: [room], agents, accounts: [] },
    { t: 'd', at: start + 10 * MINUTE, agents: [['a1', { status: 'working', statusSince: start + 10 * MINUTE }]] },
    {
      t: 'd',
      at: start + 20 * MINUTE,
      agents: [
        ['a2', { status: 'waiting', statusSince: start + 20 * MINUTE }],
        ['a1', { status: 'working' }],
      ],
    },
    { t: 'k', at: start + 30 * MINUTE, v: 1, every: 5 * MINUTE, rooms: [room], agents, accounts: [] },
    { t: 'end', at: start + 60 * MINUTE, reason: 'limit' },
  ];
  return records.map((record) => JSON.stringify(record)).join('\n');
}

function installServer(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      log.push(`fetch ${path}`);
      const next = fetches.shift();
      if (!next || next === 'fail') throw new Error('offline');
      return new Response(next.body, { status: next.status });
    }),
  );
}

function fakeContext(): UiContext {
  const root = dom.document.createElement('div');
  return {
    root,
    now: () => Date.now(),
    invalidate: () => void 0,
    announce: (text: string) => log.push(`announce ${text}`),
    store: {
      pushReplay: (snapshot: { agents: Array<{ id: string; status: string }>; rooms: unknown[] }) =>
        log.push(`pushReplay ${snapshot.agents.map((a) => `${a.id}:${a.status}`).join(',')} rooms=${snapshot.rooms.length}`),
      stopReplay: () => log.push('stopReplay'),
    },
    world: {
      setPlayback: (playback: { clock(): number; scale(): number } | null) =>
        log.push(`setPlayback ${playback ? `clock=${playback.clock()} scale=${playback.scale().toFixed(3)}` : 'null'}`),
    },
  } as unknown as UiContext;
}

function installCanvas(): void {
  const calls: string[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (self, name: string) =>
      self[name] ??
      ((...args: unknown[]) =>
        void calls.push(`${name}(${args.map((arg) => (typeof arg === 'number' ? arg.toFixed(2) : String(arg))).join(',')})`)),
    set: (self, name: string, value: unknown) => {
      calls.push(`${name}=${String(value)}`);
      self[name] = value;
      return true;
    },
  });
  FakeElement.prototype.getContext = () => {
    log.push(`canvas calls: ${calls.splice(0).join(' ')}`);
    return context as never;
  };
}

const find = (root: FakeElement, className: string): FakeElement => root.querySelector(`.${className}`)!;

function snap(label: string, player: TimelapsePlayer, ctx: UiContext): void {
  player.render();
  log.push(
    `${label}: ${serialize(player.el as unknown as FakeElement)}`,
    `badge ${serialize(player.badge as unknown as FakeElement)}`,
    `vignette ${serialize(player.vignette as unknown as FakeElement)}`,
  );
  log.push(
    `root ${serialize(ctx.root as unknown as FakeElement)} html ${serialize(dom.document.documentElement)} replayTime=${player.replayTime} isOpen=${player.isOpen}`,
  );
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 6; turn++) await vi.advanceTimersByTimeAsync(20);
}

describe('timelapse: golden transcript', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
    dom = installFakeDom();
    log = [];
    observers = [];
    fetches = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => setTimeout(callback, 16));
    vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    vi.stubGlobal('console', { ...console, warn: (...args: unknown[]) => log.push(`warn ${args.map(String).join(' ')}`) });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          observers.push(callback);
        }
        observe(): void {}
      },
    );
    installServer();
    installCanvas();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens, plays, scrubs, switches day and closes', async () => {
    const days = [
      { day: '2026-10-07', from: at(7, 9), to: at(7, 10) },
      { day: '2026-10-08', from: at(8, 9), to: at(8, 10) },
    ];
    fetches.push(
      { status: 200, body: JSON.stringify({ recording: true, days }) },
      { status: 200, body: dayRecords(8, true) },
      { status: 200, body: dayRecords(7, false) },
    );
    const ctx = fakeContext();
    const player = new TimelapsePlayer(ctx);
    const chart = find(player.el as unknown as FakeElement, 'ui-lapse__chart');
    Object.assign(chart, { clientWidth: 600, clientHeight: 40 });
    Object.assign(player.el, { offsetHeight: 90 });
    snap('closed', player, ctx);
    player.toggle();
    snap('loading', player, ctx);
    await settle();
    for (const callback of observers) callback();
    snap('ready', player, ctx);

    const el = player.el as unknown as FakeElement;
    const play = find(el, 'ui-lapse__play');
    play.dispatchEvent(makeEvent('click'));
    await vi.advanceTimersByTimeAsync(1_000);
    snap('playing', player, ctx);
    const speeds = find(el, 'ui-lapse__speed');
    (speeds.children[2] as FakeElement).dispatchEvent(makeEvent('click'));
    await vi.advanceTimersByTimeAsync(500);
    (speeds.children[2] as FakeElement).dispatchEvent(makeEvent('keydown', { key: 'ArrowRight' }));
    (speeds.children[0] as FakeElement).dispatchEvent(makeEvent('keydown', { key: 'ArrowUp' }));
    (speeds.children[1] as FakeElement).dispatchEvent(makeEvent('keydown', { key: 'x' }));
    snap('speed keys', player, ctx);
    play.dispatchEvent(makeEvent('click'));
    snap('paused', player, ctx);

    const range = find(el, 'ui-lapse__range');
    range.value = '600';
    range.dispatchEvent(makeEvent('input'));
    snap('scrub input', player, ctx);
    range.value = '1200';
    range.dispatchEvent(makeEvent('change'));
    snap('scrub change', player, ctx);
    range.dispatchEvent(makeEvent('keydown', { key: ' ' }));
    await vi.advanceTimersByTimeAsync(3_000);
    range.dispatchEvent(makeEvent('keydown', { key: 'a' }));
    snap('space plays', player, ctx);

    const peak = find(el, 'ui-lapse__peak');
    if (peak) peak.dispatchEvent(makeEvent('click'));
    find(el, 'ui-lapse__demo').dispatchEvent(makeEvent('click'));
    snap('demo toggled', player, ctx);
    range.value = '3599';
    range.dispatchEvent(makeEvent('change'));
    await vi.advanceTimersByTimeAsync(5_000);
    snap('reached the end', player, ctx);
    play.dispatchEvent(makeEvent('click'));
    await vi.advanceTimersByTimeAsync(300);

    const select = find(el, 'ui-lapse__day');
    select.value = '2026-10-07';
    select.dispatchEvent(makeEvent('change'));
    await settle();
    snap('other day', player, ctx);
    select.value = '2026-10-08';
    select.dispatchEvent(makeEvent('change'));
    await settle();
    snap('back to the cached day', player, ctx);
    el.dispatchEvent(makeEvent('keydown', { key: 'Escape', defaultPrevented: false }));
    snap('closed by Escape', player, ctx);
    player.close();
    await player.show();
    await settle();
    el.dispatchEvent(makeEvent('keydown', { key: 'Enter' }));
    find(el, 'ui-lapse__live').dispatchEvent(makeEvent('click'));
    snap('closed by the live button', player, ctx);
    expectGolden(import.meta.url, 'timelapse-player', log.join('\n'));
  });

  it('shows why there is nothing to play', async () => {
    const scenarios: Array<{ label: string; replies: typeof fetches }> = [
      { label: 'no days, recording', replies: [{ status: 200, body: JSON.stringify({ recording: true, days: [] }) }] },
      { label: 'no days, recording off', replies: [{ status: 200, body: JSON.stringify({ recording: false, days: [] }) }] },
      { label: 'server error', replies: [{ status: 500, body: '{}' }] },
      { label: 'offline', replies: ['fail'] },
      {
        label: 'empty day',
        replies: [
          { status: 200, body: JSON.stringify({ recording: true, days: [{ day: '2026-10-08', from: 0, to: 1 }] }) },
          { status: 200, body: '' },
        ],
      },
      {
        label: 'day fails',
        replies: [{ status: 200, body: JSON.stringify({ recording: true, days: [{ day: '2026-10-08', from: 0, to: 1 }] }) }, 'fail'],
      },
    ];
    for (const scenario of scenarios) {
      fetches.splice(0, fetches.length, ...scenario.replies);
      const ctx = fakeContext();
      const player = new TimelapsePlayer(ctx);
      player.toggle();
      await settle();
      snap(scenario.label, player, ctx);
      player.close();
    }
    expectGolden(import.meta.url, 'timelapse-empty', log.join('\n'));
  });
});
