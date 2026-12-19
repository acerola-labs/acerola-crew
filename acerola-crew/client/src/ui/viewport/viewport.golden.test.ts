// Regression net of the free area (FreeArea): measuring, CSS variables, the double click guard, kept focus and camera
// interactions are driven on a fake DOM with a fake world, and everything observable is recorded. Re-record with
// UPDATE_GOLDEN=1 only when a behavior change is intended.
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import type { Selection, ViewInsets, WorldApi } from '../../world/api.module';
import { fireOnWindow, installFakeDom, makeEvent, type FakeDomHandle, type FakeElement } from '../fake/part-dom.util';
import { expectGolden } from '../golden-file.util';
import { FreeArea, type PanelFlags } from './viewport.component';

let dom: FakeDomHandle;
let log: string[];
let selection: Selection;
let observers: Array<() => void>;
let throwOnInsets = false;

function fakeWorld(): WorldApi {
  return {
    setViewInsets: (insets: ViewInsets) => {
      if (throwOnInsets) throw new Error('boom');
      log.push(`setViewInsets ${JSON.stringify(insets)}`);
    },
    getSelection: () => selection,
    getOptions: () => ({ followSelected: true }),
    focusAgent: (id: string, options: unknown) => log.push(`focusAgent ${id} ${JSON.stringify(options)}`),
    focusRoom: (id: string) => log.push(`focusRoom ${id}`),
    screenPositionOf: (id: string) => (id === 'hidden' ? { x: 5000, y: 5000 } : { x: 600, y: 400 }),
  } as unknown as WorldApi;
}

function layout(element: FakeElement, box: { left?: number; top?: number; width?: number; height?: number }): FakeElement {
  Object.assign(element, {
    offsetLeft: box.left ?? 0,
    offsetTop: box.top ?? 0,
    offsetWidth: box.width ?? 0,
    offsetHeight: box.height ?? 0,
  });
  return element;
}

function build(flags: () => PanelFlags): {
  area: FreeArea;
  root: FakeElement;
  drawer: FakeElement;
  feed: FakeElement;
  canvas: FakeElement;
} {
  const make = (tag: string) => dom.document.createElement(tag);
  const root = make('div');
  const topbar = layout(make('header'), { height: 64 });
  const sidebar = layout(make('aside'), { width: 300 });
  const drawer = layout(make('aside'), { left: 1000, top: 70, width: 200 });
  const feed = layout(make('section'), { left: 320, width: 500 });
  const canvas = make('canvas');
  dom.document.body.append(root, canvas);
  const area = new FreeArea(fakeWorld(), { root, topbar, sidebar, drawer, feed } as never, flags);
  const probes = root.children[0] as FakeElement;
  layout(probes.children[0] as FakeElement, { height: 200 });
  layout(probes.children[1] as FakeElement, { height: 38 });
  layout(probes.children[2] as FakeElement, { width: 10 });
  return { area, root, drawer, feed, canvas };
}

const rootVars = (root: FakeElement): string => [...root.style.props].map(([name, value]) => `${name}=${value}`).join(' ');

describe('viewport: golden transcript', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    dom = installFakeDom();
    log = [];
    selection = null;
    observers = [];
    throwOnInsets = false;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          observers.push(callback);
        }
        observe(): void {}
      },
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('measures, guards the double click and keeps the focus', () => {
    let flags: PanelFlags = { sidebar: true, feed: true, drawer: false, narrow: false };
    const { area, root, drawer, feed } = build(() => flags);
    area.sync();
    log.push(`vars ${rootVars(root)} insets=${JSON.stringify(area.insets)}`);
    flags = { ...flags, drawer: true };
    area.sync();
    log.push(`drawer open: ${rootVars(root)}`);
    area.sync({ refocus: false });

    selection = { type: 'agent', id: 'a1' };
    area.selectionChangedExternally(null, selection);
    log.push(`guarding=${area.guarding} drawer=${drawer.className}`);
    vi.advanceTimersByTime(380);
    log.push(`guard over guarding=${area.guarding} drawer=${drawer.className}`);
    vi.advanceTimersByTime(480);
    selection = { type: 'agent', id: 'hidden' };
    area.selectionChangedExternally({ type: 'agent', id: 'a1' }, selection);
    vi.advanceTimersByTime(380 + 480);
    area.selectionChangedExternally(selection, null);
    log.push(`cleared guarding=${area.guarding}`);

    selection = { type: 'agent', id: 'a2' };
    area.setIntent(selection);
    flags = { sidebar: false, feed: false, drawer: true, narrow: false };
    area.sync();
    area.setIntent(selection, false);
    flags = { sidebar: true, feed: false, drawer: false, narrow: false };
    area.sync();
    selection = { type: 'room', id: 'r1' };
    area.setIntent(selection);
    flags = { sidebar: true, feed: true, drawer: false, narrow: false };
    area.sync();
    area.setIntent({ type: 'room', id: 'other' });
    flags = { sidebar: false, feed: true, drawer: false, narrow: false };
    area.sync();
    area.clearIntent();
    area.selectingFromUi();
    area.selectionChangedExternally(selection, { type: 'agent', id: 'zzz' });

    layout(feed, { left: 320, width: 900 });
    flags = { sidebar: true, feed: true, drawer: true, narrow: true };
    area.sync();
    log.push(`toasts ${rootVars(root)}`);
    dom.resize(390, 800);
    layout(drawer, { left: 8, top: 400, width: 380 });
    area.sync();
    log.push(`phone ${rootVars(root)}`);

    area.schedule();
    area.schedule();
    log.push(`frames=${dom.frames.length}`);
    dom.runFrames();
    for (const callback of observers) callback();
    feed.dispatchEvent(makeEvent('transitionend', { target: feed }));
    feed.dispatchEvent(makeEvent('transitionend', { target: drawer }));
    log.push(`frames after events=${dom.frames.length}`);
    dom.runFrames();
    expectGolden(import.meta.url, 'viewport-area', log.join('\n'));
  });

  it('reacts to canvas gestures and camera keys', async () => {
    let sidebar = false;
    const { area, canvas } = build(() => ({ sidebar, feed: false, drawer: false, narrow: false }));
    const input = dom.document.createElement('input');
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    selection = { type: 'agent', id: 'a1' };
    // Sets an intent, runs a gesture, then shows whether the intent survived (a resize refocuses only if it did).
    const keep = (label: string, gesture: () => void) => {
      area.setIntent(selection as NonNullable<Selection>);
      gesture();
      const start = log.length;
      sidebar = !sidebar;
      area.sync();
      log.push(`${label}: ${log.slice(start).join('|') || 'intent gone'}`);
    };
    keep('wheel on canvas', () => fireOnWindow('wheel', { target: canvas }));
    keep('wheel elsewhere', () => fireOnWindow('wheel', { target: input }));
    keep('camera key', () => fireOnWindow('keydown', { target: canvas, key: 'a' }));
    keep('other key', () => fireOnWindow('keydown', { target: canvas, key: 'x' }));
    keep('camera key with ctrl', () => fireOnWindow('keydown', { target: canvas, key: 'a', ctrlKey: true }));
    keep('camera key while typing', () => fireOnWindow('keydown', { target: input, key: 'a' }));
    keep('drag on canvas', () => {
      fireOnWindow('pointerdown', { target: canvas, clientX: 10, clientY: 10, pointerId: 1 });
      fireOnWindow('pointermove', { target: canvas, clientX: 12, clientY: 12, buttons: 1 });
      fireOnWindow('pointermove', { target: canvas, clientX: 40, clientY: 40, buttons: 1 });
    });
    keep('pointer down elsewhere then move', () => {
      fireOnWindow('pointerdown', { target: input, clientX: 10, clientY: 10, pointerId: 1 });
      fireOnWindow('pointermove', { target: canvas, clientX: 90, clientY: 90, buttons: 1 });
    });
    keep('double click on canvas', () => fireOnWindow('dblclick', { target: canvas }));
    selection = { type: 'room', id: 'r9' };
    keep('double click on a room', () => fireOnWindow('dblclick', { target: canvas }));
    selection = null;
    fireOnWindow('dblclick', { target: canvas });
    selection = { type: 'agent', id: 'a1' };
    const tap = (clientX: number, pointerType = 'touch') => {
      fireOnWindow('pointerdown', { target: canvas, clientX, clientY: 20, pointerId: 2 });
      fireOnWindow('pointerup', { target: canvas, clientX, clientY: 20, pointerType });
    };
    tap(50);
    now += 100;
    tap(55);
    await Promise.resolve();
    keep('double tap', () => undefined);
    now += 1000;
    tap(50);
    now += 100;
    tap(300);
    now += 100;
    tap(50, 'mouse');
    now += 100;
    tap(50, 'mouse');
    await Promise.resolve();
    keep('taps that do not count', () => undefined);
    expectGolden(import.meta.url, 'viewport-gestures', log.join('\n'));
  });

  it('survives a world that throws while setting the insets', () => {
    const errors: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void errors.push(args.map(String).join(' ')));
    const { area } = build(() => ({ sidebar: true, feed: true, drawer: false, narrow: false }));
    throwOnInsets = true;
    area.sync();
    log.push(...errors);
    expectGolden(import.meta.url, 'viewport-error', log.join('\n'));
  });
});
