// The fake element of the regression nets of the UI components (plain Node tests, no jsdom): attributes, classes, style,
// children, events that bubble, a few form properties and a stable serializer.
import { type FakeEvent, type FakeHandler, type Listener, makeEvent } from './fake-event.util';
import { FakeClassList, FakeStyle } from './fake-style.util';

/** A text node. */
export class FakeText {
  parentNode: FakeElement | null = null;
  constructor(public data: string) {}
  get textContent(): string {
    return this.data;
  }
}

/** What a node can be inside a fake element. */
export type FakeNode = FakeElement | FakeText;
type FakeChild = FakeNode | string;

/** Document-wide state the elements consult: the page body and the focused element. */
export const domState: { body: FakeElement | null; active: FakeElement | null } = { body: null, active: null };

/** An element (a tag named `#fragment` acts as a document fragment). */
export class FakeElement {
  readonly attrs = new Map<string, string>();
  readonly children: FakeNode[] = [];
  readonly style = new FakeStyle();
  readonly classList = new FakeClassList(this);
  readonly dataset: Record<string, string> = {};
  parentNode: FakeElement | null = null;
  rawHtml: string | null = null;
  value = '';
  selectionStart = 0;
  selectionEnd = 0;
  disabled = false;
  tabIndex = 0;
  offsetWidth = 0;
  offsetHeight = 0;
  offsetLeft = 0;
  offsetTop = 0;
  clientWidth = 0;
  clientHeight = 0;
  scrollHeight = 0;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(readonly tagName: string) {}

  get isConnected(): boolean {
    let node: FakeElement | null = this;
    while (node?.parentNode) node = node.parentNode;
    return node === domState.body;
  }
  get offsetParent(): FakeElement | null {
    return this.isConnected ? domState.body : null;
  }
  get isContentEditable(): boolean {
    return false;
  }
  get firstChild(): FakeNode | null {
    return this.children[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    const siblings = this.parentNode?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get textContent(): string {
    return this.children.map((child) => child.textContent).join('');
  }
  set textContent(value: string) {
    this.replaceChildren(...(value === '' ? [] : [new FakeText(value)]));
  }
  get innerHTML(): string {
    return this.rawHtml ?? '';
  }
  set innerHTML(value: string) {
    this.replaceChildren();
    this.rawHtml = value;
  }

  // Properties that live in an attribute.
  private attr(name: string): string {
    return this.attrs.get(name) ?? '';
  }
  get className(): string {
    return this.attr('class');
  }
  set className(value: string) {
    this.attrs.set('class', value);
  }
  get id(): string {
    return this.attr('id');
  }
  set id(value: string) {
    this.attrs.set('id', value);
  }
  get title(): string {
    return this.attr('title');
  }
  set title(value: string) {
    this.attrs.set('title', value);
  }
  get href(): string {
    return this.attr('href');
  }
  set href(value: string) {
    this.attrs.set('href', value);
  }
  get target(): string {
    return this.attr('target');
  }
  set target(value: string) {
    this.attrs.set('target', value);
  }
  get rel(): string {
    return this.attr('rel');
  }
  set rel(value: string) {
    this.attrs.set('rel', value);
  }
  get hidden(): boolean {
    return this.attrs.has('hidden');
  }
  set hidden(value: boolean) {
    if (value) this.attrs.set('hidden', '');
    else this.attrs.delete('hidden');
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

  /** Detaches the node from its old parent; a fragment gives its children instead of itself. */
  private adopt(node: FakeChild): FakeNode[] {
    const made = typeof node === 'string' ? new FakeText(node) : node;
    if (made instanceof FakeElement && made.tagName === '#fragment') {
      const moved = [...made.children];
      made.children.length = 0;
      return moved;
    }
    made.parentNode?.removeChild(made);
    return [made];
  }

  append(...nodes: FakeChild[]): void {
    this.insertAll(this.children.length, nodes);
  }
  prepend(...nodes: FakeChild[]): void {
    this.insertAll(0, nodes);
  }
  insertBefore(node: FakeNode, reference: FakeNode | null): void {
    const index = reference ? this.children.indexOf(reference) : -1;
    this.insertAll(index < 0 ? this.children.length : index, [node]);
  }
  private insertAll(index: number, nodes: FakeChild[]): void {
    const adopted = nodes.flatMap((node) => this.adopt(node));
    for (const child of adopted) child.parentNode = this;
    this.children.splice(Math.min(index, this.children.length), 0, ...adopted);
  }
  replaceChildren(...nodes: FakeChild[]): void {
    for (const child of this.children) child.parentNode = null;
    this.children.length = 0;
    this.rawHtml = null;
    this.append(...nodes);
  }
  removeChild(child: FakeNode): void {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
  }
  remove(): void {
    this.parentNode?.removeChild(this);
  }
  contains(other: unknown): boolean {
    for (let node = other as FakeElement | null; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
  closest(selector: string): FakeElement | null {
    const options = selector.split(',').map((part) => part.trim());
    for (let node: FakeElement | null = this; node; node = node.parentNode)
      if (options.some((option) => node?.matches(option))) return node;
    return null;
  }
  querySelector(selector: string): FakeElement | null {
    for (const child of this.children) {
      if (!(child instanceof FakeElement)) continue;
      if (child.matches(selector)) return child;
      const deeper = child.querySelector(selector);
      if (deeper) return deeper;
    }
    return null;
  }
  /** Only tag names, `.class` and `tag[attribute]` selectors. */
  matches(selector: string): boolean {
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    const [tag, attribute] = selector.split('[');
    if (attribute) return this.tagName === tag && this.attrs.has(attribute.replace(']', '').split('=')[0]);
    return this.tagName === selector;
  }

  addEventListener(type: string, handler: FakeHandler, options?: boolean | { once?: boolean }): void {
    const once = typeof options === 'object' && options.once === true;
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), { handler, once }]);
  }
  removeEventListener(type: string, handler: FakeHandler): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((listener) => listener.handler !== handler),
    );
  }
  /** Runs this element's own listeners for the event. */
  fire(event: FakeEvent): void {
    event.currentTarget = this;
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      if (listener.once) this.removeEventListener(event.type, listener.handler);
      listener.handler(event);
    }
  }
  /** Fires the event here and up the parents until a handler stops it. */
  dispatchEvent(event: FakeEvent): boolean {
    event.target ??= this;
    for (let node: FakeElement | null = this; node && !event.propagationStopped; node = node.parentNode) node.fire(event);
    return !event.defaultPrevented;
  }

  focus(): void {
    domState.active = this;
    this.dispatchEvent(makeEvent('focus'));
  }
  blur(): void {
    if (domState.active === this) domState.active = domState.body;
    this.dispatchEvent(makeEvent('blur'));
  }
  select(): void {
    this.selectionStart = 0;
    this.selectionEnd = this.value.length;
  }
  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }
  scrollIntoView(): void {
    // no layout
  }
  setPointerCapture(): void {
    // no pointers
  }
  releasePointerCapture(): void {
    // no pointers
  }
  hasPointerCapture(): boolean {
    return true;
  }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: this.offsetLeft, top: this.offsetTop, width: this.offsetWidth, height: this.offsetHeight };
  }
  getContext(): null {
    return null;
  }
}
