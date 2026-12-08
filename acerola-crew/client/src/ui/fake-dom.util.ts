// Fake document and globals for the regression nets of the UI components (plain Node tests, no jsdom). It installs the
// DOM globals the components read (document, window events, storage, animation frames) on top of the fake element.
import { vi } from 'vitest';
import { domState, FakeElement, FakeText } from './fake-element.util';
import { makeEvent, type FakeEvent, type FakeHandler } from './fake-event.util';

export { FakeElement } from './fake-element.util';
export { makeEvent, type FakeEvent } from './fake-event.util';
export { serialize } from './fake-serialize.util';

/** The `a` element: the markdown renderer checks `instanceof HTMLAnchorElement`. */
export class FakeAnchor extends FakeElement {}
/** The `canvas` element. */
export class FakeCanvas extends FakeElement {}
/** The `input` element. */
export class FakeInput extends FakeElement {}
/** The `textarea` element. */
export class FakeTextArea extends FakeElement {}
/** The `select` element. */
export class FakeSelect extends FakeElement {}

/** Element class per tag name (the rest are plain elements). */
const TAG_CLASSES: Record<string, new (tag: string) => FakeElement> = {
  a: FakeAnchor,
  canvas: FakeCanvas,
  input: FakeInput,
  textarea: FakeTextArea,
  select: FakeSelect,
};

/** The document: creates elements and tracks the focused one. */
export class FakeDocument {
  readonly body = new FakeElement('body');
  readonly documentElement = new FakeElement('html');
  private readonly events = new FakeElement('document');

  constructor() {
    domState.body = this.body;
    domState.active = this.body;
  }

  get activeElement(): FakeElement | null {
    return domState.active;
  }
  createElement(tag: string): FakeElement {
    return new (TAG_CLASSES[tag] ?? FakeElement)(tag);
  }
  createTextNode(text: string): FakeText {
    return new FakeText(text);
  }
  createDocumentFragment(): FakeElement {
    return new FakeElement('#fragment');
  }
  addEventListener(type: string, handler: FakeHandler): void {
    this.events.addEventListener(type, handler);
  }
  execCommand(): boolean {
    return false;
  }
}

/** Window-level listeners (resize, pointer events...) registered through the global `addEventListener`. */
const windowListeners = new Map<string, FakeHandler[]>();

/** Fires the event on every window listener of its type. */
export function fireOnWindow(type: string, fields: Record<string, unknown> = {}): FakeEvent {
  const event = makeEvent(type, fields);
  for (const handler of windowListeners.get(type) ?? []) handler(event);
  return event;
}

/** Everything a test can drive after installing the fake DOM. */
export interface FakeDomHandle {
  document: FakeDocument;
  storage: Map<string, string>;
  frames: Array<() => void>;
  /** Runs the queued animation frames once. */
  runFrames(): void;
  /** Sets the window size. */
  resize(width: number, height: number): void;
}

/** Storage that behaves like localStorage on top of a map the test can inspect. */
function storageOver(storage: Map<string, string>): Record<string, unknown> {
  return {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
}

/** Installs the fake DOM as globals; call `vi.unstubAllGlobals()` to undo it. */
export function installFakeDom(): FakeDomHandle {
  const document = new FakeDocument();
  const storage = new Map<string, string>();
  const frames: Array<() => void> = [];
  windowListeners.clear();
  const globals: Record<string, unknown> = {
    document,
    HTMLElement: FakeElement,
    Element: FakeElement,
    Node: FakeElement,
    HTMLAnchorElement: FakeAnchor,
    HTMLCanvasElement: FakeCanvas,
    HTMLInputElement: FakeInput,
    HTMLTextAreaElement: FakeTextArea,
    HTMLSelectElement: FakeSelect,
    innerWidth: 1200,
    innerHeight: 800,
    localStorage: storageOver(storage),
    addEventListener: (type: string, handler: FakeHandler) => windowListeners.set(type, [...(windowListeners.get(type) ?? []), handler]),
    requestAnimationFrame: (callback: () => void) => frames.push(callback),
    cancelAnimationFrame: () => undefined,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: () => ({ matches: false }),
  };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  return {
    document,
    storage,
    frames,
    runFrames: () => frames.splice(0).forEach((callback) => callback()),
    resize: (width, height) => {
      vi.stubGlobal('innerWidth', width);
      vi.stubGlobal('innerHeight', height);
    },
  };
}
