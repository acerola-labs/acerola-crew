// DOM helpers of the interface: element creation (`h`), minimal updates and the clipboard fallback. Keyed lists and the
// motion helpers live in their own modules and are re-exported here, so every caller keeps importing from this file.

export { animateOut, markEntering, prefersReducedMotion } from './dom-motion.util';
export { KeyedList, type KeyedListOptions } from './keyed-list.component';

/** One child of an element: a node, a text, or nothing (null/undefined/false are skipped). */
type Child = Node | string | null | undefined | false;

/** Event handlers by event name, typed from the DOM event map. */
type Handlers = Partial<{ [K in keyof HTMLElementEventMap]: (ev: HTMLElementEventMap[K]) => void }>;

/** What `h` can set on a new element. */
type Props = {
  class?: string;
  text?: string;
  title?: string;
  style?: string;
  role?: string;
  tabIndex?: number;
  hidden?: boolean;
  type?: string;
  on?: Handlers;
  /** Arbitrary attributes (aria-*, data-*, ...); undefined and false are skipped, true becomes an empty attribute. */
  attrs?: Record<string, string | number | boolean | undefined>;
};

/** Writes the attributes of `attrs` that carry a value. */
function applyAttrs(element: HTMLElement, attrs: NonNullable<Props['attrs']>): void {
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== false) element.setAttribute(name, value === true ? '' : String(value));
  }
}

/** Subscribes every handler of `on`. */
function applyHandlers(element: HTMLElement, handlers: Handlers): void {
  for (const [name, handler] of Object.entries(handlers)) element.addEventListener(name, handler as EventListener);
}

/** Sets the class, the text, the tooltip and the inline style. */
function applyContent(element: HTMLElement, props: Props): void {
  if (props.class) element.className = props.class;
  if (props.text !== undefined) element.textContent = props.text;
  if (props.title) element.title = props.title;
  if (props.style) element.setAttribute('style', props.style);
}

/** Sets the role, the tab index, `hidden` and the type. */
function applyBehavior(element: HTMLElement, props: Props): void {
  if (props.role) element.setAttribute('role', props.role);
  if (props.tabIndex !== undefined) element.tabIndex = props.tabIndex;
  if (props.hidden) element.hidden = true;
  if (props.type) element.setAttribute('type', props.type);
}

/** Creates an element with props and children. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  applyContent(element, props);
  applyBehavior(element, props);
  if (props.attrs) applyAttrs(element, props.attrs);
  if (props.on) applyHandlers(element, props.on);
  for (const child of children) if (child !== null && child !== undefined && child !== false) element.append(child);
  return element;
}

/** Button holding an icon (markup) with an accessible label; `extraClass` is appended to the base class. */
export function iconButton(icon: string, label: string, onClick: (ev: MouseEvent) => void, extraClass = ''): HTMLButtonElement {
  const button = h('button', {
    class: `ui-icon-btn ${extraClass}`.trim(),
    type: 'button',
    title: label,
    attrs: { 'aria-label': label },
    on: { click: onClick },
  });
  button.innerHTML = icon;
  return button;
}

/** Updates the text only when it changed (avoids needless relayout). */
export function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** Sets an attribute only when it differs; null/undefined removes it (when present). */
export function setAttr(element: Element, name: string, value: string | null | undefined): void {
  if (value === null || value === undefined) {
    if (element.hasAttribute(name)) element.removeAttribute(name);
  } else if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

/** Updates the tooltip only when it changed. */
export function setTitle(element: HTMLElement, title: string): void {
  if (element.title !== title) element.title = title;
}

/** Sets a CSS custom property only when its value changed. */
export function setStyleVar(element: HTMLElement, name: string, value: string): void {
  if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
}

/** Updates `hidden` only when it changed. */
export function setHidden(element: HTMLElement, hidden: boolean): void {
  if (element.hidden !== hidden) element.hidden = hidden;
}

/** Adjusts the class of a "group" (e.g. status-*) by swapping the previous one for the new one. */
export function setVariant(element: HTMLElement, prefix: string, value: string): void {
  const key = `__variant_${prefix}`;
  const stored = element as unknown as Record<string, string | undefined>;
  const previous = stored[key];
  if (previous === value) return;
  if (previous) element.classList.remove(`${prefix}${previous}`);
  element.classList.add(`${prefix}${value}`);
  stored[key] = value;
}

/** Runs the browser copy command; false when it throws. */
function execCopyCommand(): boolean {
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  }
}

/** Copies through a hidden textarea (for contexts without the Clipboard API) and returns whether it worked. */
function copyWithTextarea(text: string): boolean {
  const field = h('textarea', { style: 'position:fixed;opacity:0;pointer-events:none' });
  field.value = text;
  // With a modal dialog open the rest of the page is inert (and the field could not be selected): it goes inside it.
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  (active?.closest('dialog[open]') ?? document.body).append(field);
  field.select();
  const copied = execCopyCommand();
  field.remove();
  active?.focus();
  return copied;
}

/** Copies text to the clipboard, falling back to a hidden textarea where the Clipboard API is unavailable. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyWithTextarea(text);
  }
}
