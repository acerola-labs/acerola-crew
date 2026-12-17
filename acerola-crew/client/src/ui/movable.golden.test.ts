// Regression net of the movable windows: drags, resizes, docking, maximizing, saved positions and narrow screens are
// driven on a fake DOM and everything observable (DOM, storage, callbacks) is recorded. Re-record with UPDATE_GOLDEN=1
// only when a behavior change is intended.
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { fireOnWindow, installFakeDom, makeEvent, serialize, type FakeDomHandle, type FakeElement } from './fake/part-dom.util';
import { expectGolden } from './golden-file.util';
import { Movable, maximizeButton } from './movable.component';

const KEY = 'test.movable';
let dom: FakeDomHandle;
let log: string[];
let resizeCallbacks: Array<() => void>;

function setup(options: { enabled?: () => boolean } = {}): { panel: FakeElement; handle: FakeElement; movable: Movable } {
  const panel = dom.document.createElement('section');
  const handle = dom.document.createElement('header');
  const button = dom.document.createElement('button');
  handle.append(button);
  panel.append(handle);
  dom.document.body.append(panel);
  Object.assign(panel, { offsetLeft: 100, offsetTop: 50, offsetWidth: 400, offsetHeight: 300 });
  const movable = new Movable(panel as unknown as HTMLElement, handle as unknown as HTMLElement, {
    key: KEY,
    enabled: options.enabled,
    onChange: (floating) => log.push(`onChange ${floating}`),
    onMove: () => log.push('onMove'),
  });
  return { panel, handle, movable };
}

const snap = (label: string, panel: FakeElement): void => {
  log.push(`${label}: ${serialize(panel)} storage=${dom.storage.get(KEY) ?? '-'}`);
};

const pointer = (type: string, target: FakeElement, x: number, y: number, extra: Record<string, unknown> = {}): void => {
  target.dispatchEvent(makeEvent(type, { button: 0, pointerId: 1, clientX: x, clientY: y, ...extra }));
};

describe('movable: golden transcript', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    dom = installFakeDom();
    log = [];
    resizeCallbacks = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resizeCallbacks.push(callback);
        }
        observe(): void {}
      },
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('drag, dock, resize, maximize and restore', () => {
    const { panel, handle, movable } = setup();
    snap('initial', panel);
    pointer('pointerdown', handle, 110, 60);
    pointer('pointermove', handle, 112, 62);
    snap('below threshold', panel);
    pointer('pointermove', handle, 160, 120);
    snap('dragging', panel);
    pointer('pointermove', handle, 5000, 5000);
    snap('dragged far', panel);
    pointer('pointermove', handle, -4000, -4000);
    snap('dragged to the corner', panel);
    pointer('pointerup', handle, -4000, -4000);
    vi.advanceTimersByTime(300);
    snap('dropped', panel);
    log.push(`floating=${movable.floating} maximized=${movable.maximized}`);

    for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
      const grip = panel.children.find((child) => (child as FakeElement).classList?.contains(`ui-resize--${edge}`)) as FakeElement;
      pointer('pointerdown', grip, 300, 200);
      pointer('pointermove', grip, 340, 260);
      pointer('pointermove', grip, -900, -900);
      pointer('pointerup', grip, -900, -900);
      vi.advanceTimersByTime(300);
      snap(`resize ${edge}`, panel);
    }

    movable.toggleMaximize();
    snap('maximized', panel);
    pointer('pointerdown', handle, 10, 10);
    pointer('pointermove', handle, 200, 200);
    snap('drag while maximized', panel);
    movable.toggleMaximize(false);
    handle.dispatchEvent(makeEvent('dblclick', { target: handle }));
    snap('dblclick docks', panel);
    handle.dispatchEvent(makeEvent('dblclick', { target: handle }));
    movable.dock();
    log.push(`floating=${movable.floating}`);
    expectGolden(import.meta.url, 'movable-drag', log.join('\n'));
  });

  it('saved position, narrow screens, restore and the size observer', () => {
    dom.storage.set(KEY, JSON.stringify({ x: 40, y: 30, w: 500, h: 320 }));
    let wide = true;
    const { panel, handle, movable } = setup({ enabled: () => wide });
    snap('loaded', panel);
    vi.runAllTimers();
    wide = false;
    fireOnWindow('resize');
    snap('narrow', panel);
    wide = true;
    fireOnWindow('resize');
    snap('wide again', panel);
    fireOnWindow('resize');
    Object.assign(panel, { offsetWidth: 640, offsetHeight: 410 });
    for (const callback of resizeCallbacks) callback();
    vi.advanceTimersByTime(300);
    snap('observed size', panel);
    const button = handle.children[0] as FakeElement;
    pointer('pointerdown', button, 10, 10, { target: button });
    pointer('pointermove', button, 400, 400, { target: button });
    snap('drag from a button is ignored', panel);
    dom.storage.set(KEY, JSON.stringify({ x: 5, y: 6, w: 360, h: 200 }));
    movable.restore();
    snap('restored', panel);
    dom.storage.set(KEY, 'not json');
    movable.restore();
    snap('restored from garbage', panel);
    dom.storage.set(KEY, JSON.stringify({ x: 1, y: 'a', w: 2, h: 3 }));
    movable.restore();
    snap('restored from a bad box', panel);
    vi.runAllTimers();
    expectGolden(import.meta.url, 'movable-saved', log.join('\n'));
  });

  it('maximize button', () => {
    const { movable } = setup();
    const toggled: string[] = [];
    const button = maximizeButton(
      () => movable,
      () => toggled.push('toggled'),
    ) as unknown as FakeElement;
    log.push(serialize(button));
    button.dispatchEvent(makeEvent('click'));
    log.push(serialize(button), `maximized=${movable.maximized}`);
    button.dispatchEvent(makeEvent('click'));
    log.push(serialize(button), toggled.join(','));
    log.push(serialize(maximizeButton(() => undefined) as unknown as FakeElement));
    expectGolden(import.meta.url, 'movable-button', log.join('\n'));
  });
});
