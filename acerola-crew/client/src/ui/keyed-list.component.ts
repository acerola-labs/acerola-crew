// Keyed list: keeps a container's children in step with an array of items, touching only what changed.
import { animateOut, markEntering } from './dom-motion.util';

/** How a keyed list builds, refreshes and identifies the element of each item. */
export interface KeyedListOptions<T, E extends HTMLElement> {
  /** Stable identity of an item. */
  key(item: T): string;
  /** Builds the element of an item that just appeared. */
  create(item: T): E;
  /** Brings an existing element up to date with its item. */
  update(element: E, item: T): void;
  /** Animates entries/exits (default: true). */
  animate?: boolean;
}

/** Class of an element that is playing its leave animation. */
const LEAVING_CLASS = 'is-leaving';

/**
 * List reconciled by key: creates, updates, reorders and removes (with animation) only what changed.
 * Elements that are leaving stay in place until the animation ends.
 */
export class KeyedList<T, E extends HTMLElement = HTMLElement> {
  private nodes = new Map<string, E>();
  private leaving = new Map<string, E>();
  private initialized = false;

  constructor(
    readonly container: HTMLElement,
    private options: KeyedListOptions<T, E>,
  ) {}

  /** Number of live (not leaving) items. */
  get size(): number {
    return this.nodes.size;
  }

  /** The element of the item with this key, if it is live. */
  get(key: string): E | undefined {
    return this.nodes.get(key);
  }

  /** Keys of the live items, in creation order. */
  keys(): IterableIterator<string> {
    return this.nodes.keys();
  }

  /** Reconciles the container with `items`: create, update and reorder what is wanted, retire what is gone. */
  sync(items: readonly T[]): void {
    const animate = this.options.animate !== false && this.initialized;
    const wanted = new Set(items.map((item) => this.options.key(item)));
    const seen = new Set<string>();
    let cursor: ChildNode | null = this.container.firstChild;
    for (const item of items) {
      const key = this.options.key(item);
      if (seen.has(key)) continue;
      seen.add(key);
      const element = this.elementFor(key, item, animate);
      this.options.update(element, item);
      cursor = this.place(element, this.skipStale(cursor, wanted));
    }
    this.retireMissing(seen, animate);
    this.initialized = true;
  }

  /** Removes every element at once; the next fill is "from scratch", without per-item enter animations. */
  clear(): void {
    for (const element of this.nodes.values()) element.remove();
    for (const element of this.leaving.values()) element.remove();
    this.nodes.clear();
    this.leaving.clear();
    this.initialized = false;
  }

  /** The element of a key: the live one, or a new one (replacing a copy that was still leaving). */
  private elementFor(key: string, item: T, animate: boolean): E {
    const existing = this.nodes.get(key);
    if (existing) return existing;
    this.discardLeaving(key);
    const element = this.options.create(item);
    element.dataset.key = key;
    this.nodes.set(key, element);
    if (animate) markEntering(element);
    return element;
  }

  /** The key came back before its old element finished leaving: drop the old one so a new one is created. */
  private discardLeaving(key: string): void {
    const old = this.leaving.get(key);
    if (!old) return;
    old.getAnimations?.().forEach((animation) => animation.cancel());
    old.remove();
    this.leaving.delete(key);
  }

  /** Skips nodes that are leaving or about to leave: they stay where they are and do not push the others. */
  private skipStale(cursor: ChildNode | null, wanted: ReadonlySet<string>): ChildNode | null {
    let node = cursor;
    while (node && (this.isLeaving(node) || !wanted.has((node as HTMLElement).dataset?.key ?? ''))) node = node.nextSibling;
    return node;
  }

  /** Puts the element at the cursor and returns the cursor for the next item. */
  private place(element: E, cursor: ChildNode | null): ChildNode | null {
    if (cursor === element) return element.nextSibling;
    this.container.insertBefore(element, cursor);
    return cursor;
  }

  /** Removes (animated when allowed) the live elements whose key is no longer wanted. */
  private retireMissing(seen: ReadonlySet<string>, animate: boolean): void {
    for (const [key, element] of this.nodes) {
      if (seen.has(key)) continue;
      this.nodes.delete(key);
      if (animate) this.leave(key, element);
      else element.remove();
    }
  }

  /** Plays the leave animation and forgets the element when it ends. */
  private leave(key: string, element: E): void {
    this.leaving.set(key, element);
    element.classList.add(LEAVING_CLASS);
    animateOut(element, () => {
      if (this.leaving.get(key) === element) this.leaving.delete(key);
      element.remove();
    });
  }

  private isLeaving(node: ChildNode): boolean {
    return node instanceof HTMLElement && node.classList.contains(LEAVING_CLASS);
  }
}
