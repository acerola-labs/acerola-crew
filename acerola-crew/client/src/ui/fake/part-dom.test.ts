// A small fake DOM for the UI regression nets: enough of Element/Document for `h()` and the components in ui/, plus a
// serializer that turns a tree into stable text (tag, attributes, properties, listeners and the ORDER of the children).
import { describe, expect, it, vi } from 'vitest';

const BOOLEAN_ATTRIBUTES: Record<string, string> = { hidden: 'hidden', disabled: 'disabled', readOnly: 'readonly', draggable: 'draggable' };

/** Splits a compound selector (`tag#id.class[attr="v"]`) into its parts. */
function parseCompound(compound: string): { tag: string; classes: string[]; attrs: [string, string | null][] } {
  const tag = /^[a-z0-9-]+/i.exec(compound)?.[0] ?? '';
  const classes = [...compound.matchAll(/\.([\w-]+)/g)].map((match) => match[1]);
  const attrs = [...compound.matchAll(/\[([\w-]+)(?:=(?:"([^"]*)"|([^\]]*)))?\]/g)].map((match): [string, string | null] => [
    match[1],
    match[2] ?? match[3] ?? null,
  ]);
  return { tag, classes, attrs };
}

/** A DOM text node. */
export class FakeText {
  parentElement: FakeElement | null = null;
  constructor(public data: string) {}
  get textContent(): string {
    return this.data;
  }
  remove(): void {
    this.parentElement?.removeChild(this);
  }
  get nextSibling(): FakeChild | null {
    return this.parentElement?.siblingAfter(this) ?? null;
  }
}

type FakeChild = FakeElement | FakeText;

/** The element used in place of HTMLElement. */
export class FakeElement {
  parentElement: FakeElement | null = null;
  childNodes: FakeChild[] = [];
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
  value = '';
  checked = false;
  rawHtml = '';
  isConnected = false;
  offsetWidth = 100;
  offsetLeft = 0;
  offsetTop = 0;
  offsetHeight = 40;
  scrollTop = 0;
  scrollHeight = 0;
  clientHeight = 0;
  naturalWidth = 0;
  files: unknown[] | null = null;
  style = new FakeStyle();
  listeners = new Map<string, ((event: FakeEvent) => void)[]>();
  readonly classList = {
    contains: (name: string) => this.classNames().includes(name),
    add: (...names: string[]) => this.setClasses([...this.classNames(), ...names.filter((name) => !this.classNames().includes(name))]),
    remove: (...names: string[]) => this.setClasses(this.classNames().filter((name) => !names.includes(name))),
    toggle: (name: string, force?: boolean) => {
      const on = force ?? !this.classNames().includes(name);
      if (on) this.classList.add(name);
      else this.classList.remove(name);
      return on;
    },
  };

  constructor(readonly tag: string) {}

  private classNames(): string[] {
    return this.className.split(' ').filter(Boolean);
  }
  private setClasses(names: string[]): void {
    this.className = names.join(' ');
  }
  get className(): string {
    return this.attrs.get('class') ?? '';
  }
  set className(value: string) {
    this.attrs.set('class', value);
  }
  get id(): string {
    return this.attrs.get('id') ?? '';
  }
  get title(): string {
    return this.attrs.get('title') ?? '';
  }
  set title(value: string) {
    this.attrs.set('title', value);
  }
  get tabIndex(): number {
    return Number(this.attrs.get('tabindex') ?? -1);
  }
  set tabIndex(value: number) {
    this.attrs.set('tabindex', String(value));
  }
  get hidden(): boolean {
    return this.attrs.has('hidden');
  }
  set hidden(value: boolean) {
    this.toggleBoolean('hidden', value);
  }
  get disabled(): boolean {
    return this.attrs.has('disabled');
  }
  set disabled(value: boolean) {
    this.toggleBoolean('disabled', value);
  }
  get readOnly(): boolean {
    return this.attrs.has('readonly');
  }
  set readOnly(value: boolean) {
    this.toggleBoolean('readonly', value);
  }
  get draggable(): boolean {
    return this.attrs.get('draggable') === 'true';
  }
  set draggable(value: boolean) {
    this.attrs.set('draggable', String(value));
  }
  private toggleBoolean(name: string, on: boolean): void {
    if (on) this.attrs.set(name, '');
    else this.attrs.delete(name);
  }

  get children(): FakeElement[] {
    return this.childNodes.filter((node): node is FakeElement => node instanceof FakeElement);
  }
  get firstChild(): FakeChild | null {
    return this.childNodes[0] ?? null;
  }
  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }
  get lastElementChild(): FakeElement | null {
    return this.children[this.children.length - 1] ?? null;
  }
  get nextSibling(): FakeChild | null {
    return this.parentElement?.siblingAfter(this) ?? null;
  }
  siblingAfter(node: FakeChild): FakeChild | null {
    return this.childNodes[this.childNodes.indexOf(node) + 1] ?? null;
  }
  get textContent(): string {
    return this.childNodes.map((node) => node.textContent).join('');
  }
  set textContent(value: string) {
    this.replaceChildren(...(value ? [value] : []));
  }
  get innerHTML(): string {
    return this.rawHtml;
  }
  set innerHTML(value: string) {
    this.replaceChildren();
    this.rawHtml = value;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  append(...items: (FakeChild | string)[]): void {
    for (const item of items) this.insertBefore(typeof item === 'string' ? new FakeText(item) : item, null);
  }
  prepend(...items: (FakeChild | string)[]): void {
    const first = this.childNodes[0] ?? null;
    for (const item of items) this.insertBefore(typeof item === 'string' ? new FakeText(item) : item, first);
  }
  insertBefore(child: FakeChild, cursor: FakeChild | null): void {
    if (child instanceof FakeElement && child.tag === '#fragment') {
      for (const inner of [...child.childNodes]) this.insertBefore(inner, cursor);
      return;
    }
    child.remove();
    const at = cursor ? this.childNodes.indexOf(cursor) : this.childNodes.length;
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child);
    child.parentElement = this;
  }
  replaceChildren(...items: (FakeChild | string)[]): void {
    for (const node of [...this.childNodes]) this.removeChild(node);
    this.rawHtml = '';
    this.append(...items);
  }
  removeChild(node: FakeChild): void {
    const at = this.childNodes.indexOf(node);
    if (at >= 0) this.childNodes.splice(at, 1);
    node.parentElement = null;
  }
  remove(): void {
    this.parentElement?.removeChild(this);
  }

  addEventListener(name: string, listener: (event: FakeEvent) => void): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  /** Runs the listeners registered for the event, with a minimal event object. */
  fire(name: string, extra: Partial<FakeEvent> = {}): FakeEvent {
    const event: FakeEvent = {
      type: name,
      target: this,
      key: '',
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {},
      ...extra,
    };
    for (const listener of this.listeners.get(name) ?? []) listener(event);
    return event;
  }
  click(): void {
    this.fire('click');
  }
  focus(): void {
    fakeDocument().activeElement = this;
  }
  blur(): void {
    if (fakeDocument().activeElement === this) fakeDocument().activeElement = null;
  }
  select(): void {}
  contains(other: FakeChild | null): boolean {
    for (let node: FakeChild | null = other; node; node = node.parentElement) if (node === this) return true;
    return false;
  }
  open = false;
  showModal(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }
  getContext(): null {
    return null;
  }
  toDataURL(): string {
    return 'data:image/png;base64,';
  }
  scrollIntoView(): void {}
  getBoundingClientRect(): Record<string, number> {
    return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
  }

  matches(selector: string): boolean {
    if (selector.includes(':')) throw new SyntaxError(`unsupported selector ${selector}`);
    return selector.split(',').some((part) => this.matchesChain(part.trim().split(/\s+/)));
  }
  private matchesChain(chain: string[]): boolean {
    if (!this.matchesCompound(chain[chain.length - 1])) return false;
    let cursor = this.parentElement;
    for (let at = chain.length - 2; at >= 0; at--) {
      while (cursor && !cursor.matchesCompound(chain[at])) cursor = cursor.parentElement;
      if (!cursor) return false;
      cursor = cursor.parentElement;
    }
    return true;
  }
  matchesCompound(compound: string): boolean {
    const parts = parseCompound(compound);
    if (parts.tag && parts.tag !== this.tag) return false;
    if (!parts.classes.every((name) => this.classNames().includes(name))) return false;
    return parts.attrs.every(([name, expected]) => {
      const actual = name.startsWith('data-') ? (this.dataset[name.slice(5)] ?? this.attrs.get(name)) : this.attrs.get(name);
      return expected === null ? actual !== undefined : actual === expected;
    });
  }
  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/** The style object: custom properties go through setProperty, the rest are plain fields. */
export class FakeStyle {
  vars = new Map<string, string>();
  [key: string]: unknown;
  getPropertyValue(name: string): string {
    return this.vars.get(name) ?? '';
  }
  setProperty(name: string, value: string): void {
    this.vars.set(name, value);
  }
}

/** Minimal event handed to the listeners fired by `fire`. */
export interface FakeEvent {
  type: string;
  target: unknown;
  key: string;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [key: string]: unknown;
}

/** The fake document. */
export class FakeDocument {
  activeElement: FakeElement | null = null;
  title = '';
  hidden = false;
  readonly body = new FakeElement('body');
  createElement(tag: string): FakeElement {
    return new FakeElement(tag);
  }
  createDocumentFragment(): FakeElement {
    return new FakeElement('#fragment');
  }
  createTextNode(data: string): FakeText {
    return new FakeText(data);
  }
  addEventListener(): void {}
  querySelector(): null {
    return null;
  }
}

let current: FakeDocument | null = null;
function fakeDocument(): FakeDocument {
  if (!current) throw new Error('installFakeDom() was not called');
  return current;
}

/** Callbacks queued by the fake requestAnimationFrame; `runFrames` runs and clears them. */
const queuedFrames: FrameRequestCallback[] = [];
/** Runs the animation frames queued so far (each callback may queue more, which wait for the next call). */
export function runFrames(): void {
  for (const callback of queuedFrames.splice(0)) callback(0);
}

/** Puts the fake DOM on globalThis (call `vi.unstubAllGlobals()` afterwards). */
export function installFakeDom(): FakeDocument {
  current = new FakeDocument();
  queuedFrames.length = 0;
  vi.stubGlobal('document', current);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Node', FakeElement);
  for (const name of ['HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement']) vi.stubGlobal(name, class {});
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('location', { hostname: 'localhost', href: 'http://localhost/', search: '', pathname: '/', reload() {} });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => queuedFrames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('window', {
    setTimeout,
    clearTimeout,
    focus() {},
    addEventListener() {},
    matchMedia: () => ({ matches: true }),
    history: { replaceState() {} },
  });
  return current;
}

const INDENT = '  ';

/** Everything about one element except its children, on one line: tag, attributes, properties and listener names. */
function describeElement(el: FakeElement): string {
  const parts = [`<${el.tag}`];
  for (const [name, value] of [...el.attrs].sort(([left], [right]) => left.localeCompare(right)))
    parts.push(`${name}=${JSON.stringify(value)}`);
  for (const [name, value] of Object.entries(el.dataset).sort(([left], [right]) => left.localeCompare(right)))
    parts.push(`data.${name}=${JSON.stringify(value)}`);
  for (const [name, value] of [...el.style.vars].sort(([left], [right]) => left.localeCompare(right)))
    parts.push(`var(${name})=${JSON.stringify(value)}`);
  for (const [name, value] of Object.entries(el.style).sort(([left], [right]) => left.localeCompare(right)))
    if (typeof value === 'string' && name !== 'vars') parts.push(`style.${name}=${JSON.stringify(value)}`);
  if (el.value) parts.push(`value=${JSON.stringify(el.value)}`);
  if (el.rawHtml) parts.push(`html=${JSON.stringify(el.rawHtml)}`);
  if (el.listeners.size) parts.push(`on:${[...el.listeners.keys()].sort().join(',')}`);
  return `${parts.join(' ')}>`;
}

/** Turns a tree into indented text; the order of the children is the order of the lines. */
export function serializeTree(node: FakeChild, depth = 0): string {
  const pad = INDENT.repeat(depth);
  if (node instanceof FakeText) return `${pad}${JSON.stringify(node.data)}`;
  const lines = [`${pad}${describeElement(node)}`];
  for (const child of node.childNodes) lines.push(serializeTree(child, depth + 1));
  return lines.join('\n');
}

describe('fake DOM', () => {
  it('serializes attributes, text and the order of the children', () => {
    installFakeDom();
    const root = document.createElement('div') as unknown as FakeElement;
    root.className = 'a b';
    root.append('hi', document.createElement('span') as unknown as FakeElement);
    root.hidden = true;
    expect(serializeTree(root)).toBe(['<div class="a b" hidden="">', '  "hi"', '  <span>'].join('\n'));
    expect(root.querySelector('span')?.tag).toBe('span');
    vi.unstubAllGlobals();
  });
});
