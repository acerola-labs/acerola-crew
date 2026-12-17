// Movable windows: dragging by the bar frees the panel from its default place (it becomes "floating"); pulling an edge or corner
// resizes it (and frees it too); a double click on the bar puts it back. Position and size are kept per panel in localStorage.
// On narrow screens the panels stay fixed.
import { ICONS } from './icons/icons.module';
import { EDGES, fitBox, loadBox, resizedBox, saveBox, type Box, type Dragging, type Edge, type Sizing } from './movable-box.util';
import { tr } from '../../../shared/i18n.module';

/** Pointer travel (px) before a press on the bar becomes a drag, and the wait before a moved box is saved. */
const DRAG_THRESHOLD = 4;
const SAVE_DELAY_MS = 250;
const BOX_PROPERTIES = ['left', 'top', 'width', 'height'];

/** Options of a movable window. */
export interface MovableOptions {
  /** Key in localStorage. */
  key: string;
  /** May it float now? (false on narrow screens). */
  enabled?: () => boolean;
  /** Called when the panel is freed or put back in place. */
  onChange?: (floating: boolean) => void;
  /** Called after moving or resizing (e.g. to refit a terminal). */
  onMove?: () => void;
}

/** A click on a button or field of the bar does not drag. */
function isInteractive(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('button, a, input, select, textarea, [role="button"], kbd');
}

/** The window rectangle as a box. */
function boxOf(panel: HTMLElement): Box {
  const rect = panel.getBoundingClientRect();
  return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
}

/** Makes a panel draggable by its bar and resizable by its edges. */
export class Movable {
  private box: Box | null = null;
  private isMaximized = false;
  private sizing: Sizing | null = null;
  private drag: Dragging | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly panel: HTMLElement,
    handle: HTMLElement,
    private readonly options: MovableOptions,
  ) {
    this.bindHandle(handle);
    for (const edge of EDGES) panel.append(this.edgeHandle(edge));
    const saved = loadBox(options.key);
    if (saved && this.allowed()) this.float(saved, false);
    addEventListener('resize', () => this.onScreenResize());
    // Resized by the corner (resize: both): keeps the new size.
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.onPanelResized()).observe(panel);
  }

  /** Whether the panel is out of its default place. */
  get floating(): boolean {
    return this.box !== null;
  }

  /** Filling the whole Crew screen (above everything; it does not drag). */
  get maximized(): boolean {
    return this.isMaximized;
  }

  /** Maximizes or restores the panel (without an argument: toggles). */
  toggleMaximize(force?: boolean): void {
    const next = force ?? !this.isMaximized;
    if (next === this.isMaximized) return;
    this.isMaximized = next;
    this.panel.classList.toggle('is-max', next);
    this.options.onMove?.();
  }

  /**
   * Rereads the saved position (another window with the same key may have changed it) and applies it: two windows that
   * take turns in the same place (the two terminals) always sit in the same position.
   */
  restore(): void {
    const saved = loadBox(this.options.key);
    if (saved && this.allowed()) this.float(saved, false);
    else if (this.box) this.clearFloating();
  }

  /** Goes back to the default place (and forgets the saved position). */
  dock(): void {
    if (!this.box) return;
    saveBox(this.options.key, null);
    this.unfloat();
  }

  private bindHandle(handle: HTMLElement): void {
    handle.classList.add('ui-move-handle');
    handle.addEventListener('pointerdown', (event) => this.onDown(event, handle));
    handle.addEventListener('pointermove', (event) => this.onMove(event));
    handle.addEventListener('pointerup', (event) => this.onUp(event, handle));
    handle.addEventListener('pointercancel', (event) => this.onUp(event, handle));
    handle.addEventListener('dblclick', (event) => {
      if (isInteractive(event.target)) return;
      if (this.isMaximized) this.toggleMaximize();
      else this.dock();
    });
  }

  private onScreenResize(): void {
    // Narrow screen: goes back in place without forgetting the saved position, which returns when the screen widens.
    if (!this.allowed()) this.unfloat();
    else if (this.box) this.apply(this.box);
    else {
      const saved = loadBox(this.options.key);
      if (saved) this.float(saved, true);
    }
  }

  private onPanelResized(): void {
    if (!this.box || this.isMaximized || this.drag?.moving || this.sizing || this.panel.hidden) return;
    const w = this.panel.offsetWidth;
    const h = this.panel.offsetHeight;
    if (!w || !h || (w === this.box.w && h === this.box.h)) return;
    this.box = { ...this.box, w, h };
    this.scheduleSave();
    this.options.onMove?.();
  }

  private allowed(): boolean {
    return this.options.enabled?.() ?? true;
  }

  /** Back to the default place without touching the saved position. */
  private unfloat(): void {
    if (!this.box) return;
    // A pending save would write a box that no longer holds (or erase the saved one).
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.clearFloating();
    this.options.onChange?.(false);
    this.options.onMove?.();
  }

  private clearFloating(): void {
    this.box = null;
    this.panel.classList.remove('is-floating');
    for (const property of BOX_PROPERTIES) this.panel.style.removeProperty(property);
  }

  private float(box: Box, notify: boolean): void {
    const was = this.box !== null;
    this.panel.classList.add('is-floating');
    this.apply(box);
    if (!was && notify) this.options.onChange?.(true);
    else if (!was) queueMicrotask(() => this.options.onChange?.(true));
  }

  /**
   * Top limit: right below the top bar, like the panels in place. Above it, the window bar would be covered and there
   * would be nothing to drag it back by (nor to close it, in the terminal).
   */
  private minTop(): number {
    const style = getComputedStyle(this.panel);
    return (parseFloat(style.getPropertyValue('--top-h')) || 0) + (parseFloat(style.getPropertyValue('--gap')) || 0);
  }

  /** Applies the box, keeping a piece of the window (and its bar) inside the screen. */
  private apply(box: Box): void {
    const { x, y, w, h } = fitBox(box, { width: innerWidth, height: innerHeight, minTop: this.minTop() });
    this.box = { x, y, w, h };
    const style = this.panel.style;
    style.left = `${Math.round(x)}px`;
    style.top = `${Math.round(y)}px`;
    style.width = `${Math.round(w)}px`;
    style.height = `${Math.round(h)}px`;
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => saveBox(this.options.key, this.box), SAVE_DELAY_MS);
  }

  // ---------------------------------------------------------------- dragging by the bar

  private onDown(event: PointerEvent, handle: HTMLElement): void {
    if (event.button !== 0 || this.isMaximized || isInteractive(event.target) || !this.allowed()) return;
    const rect = this.panel.getBoundingClientRect();
    this.drag = {
      id: event.pointerId,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY,
      moving: false,
    };
    handle.setPointerCapture(event.pointerId);
  }

  private onMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moving) {
      if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD && Math.abs(event.clientY - drag.startY) < DRAG_THRESHOLD) return;
      drag.moving = true;
      this.float(boxOf(this.panel), true);
      this.panel.classList.add('is-dragging');
    }
    event.preventDefault();
    if (this.box) this.apply({ ...this.box, x: event.clientX - drag.grabX, y: event.clientY - drag.grabY });
  }

  private onUp(event: PointerEvent, handle: HTMLElement): void {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    this.drag = null;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    if (!drag.moving) return;
    this.panel.classList.remove('is-dragging');
    this.scheduleSave();
    this.options.onMove?.();
  }

  // ---------------------------------------------------------------- resizing by the edges

  /** Invisible grip on an edge or corner: pulling it resizes the window (freeing it from its place, if it was fixed). */
  private edgeHandle(edge: Edge): HTMLElement {
    const grip = document.createElement('div');
    grip.className = `ui-resize ui-resize--${edge}`;
    grip.setAttribute('aria-hidden', 'true');
    grip.addEventListener('pointerdown', (event) => this.startResize(grip, edge, event));
    grip.addEventListener('pointermove', (event) => this.moveResize(edge, event));
    grip.addEventListener('pointerup', (event) => this.endResize(grip, event));
    grip.addEventListener('pointercancel', (event) => this.endResize(grip, event));
    return grip;
  }

  private startResize(grip: HTMLElement, edge: Edge, event: PointerEvent): void {
    if (event.button !== 0 || this.isMaximized || !this.allowed()) return;
    event.preventDefault();
    event.stopPropagation();
    if (!this.box) this.float(boxOf(this.panel), true);
    this.sizing = { id: event.pointerId, edge, startX: event.clientX, startY: event.clientY, start: { ...this.box! } };
    this.panel.classList.add('is-resizing');
    grip.setPointerCapture(event.pointerId);
  }

  private moveResize(edge: Edge, event: PointerEvent): void {
    const sizing = this.sizing;
    if (!sizing || sizing.id !== event.pointerId) return;
    const delta = { dx: event.clientX - sizing.startX, dy: event.clientY - sizing.startY };
    this.apply(resizedBox(edge, sizing.start, delta, () => this.minTop()));
  }

  private endResize(grip: HTMLElement, event: PointerEvent): void {
    if (!this.sizing || this.sizing.id !== event.pointerId) return;
    this.sizing = null;
    this.panel.classList.remove('is-resizing');
    if (grip.hasPointerCapture(event.pointerId)) grip.releasePointerCapture(event.pointerId);
    this.scheduleSave();
    this.options.onMove?.();
  }
}

/** "Expand to the whole screen / restore" button of a movable window (`get` returns its Movable). */
export function maximizeButton(get: () => Movable | undefined, onToggle?: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ui-icon-btn ui-icon-btn--sm ui-term__max';
  const sync = () => {
    const maximized = !!get()?.maximized;
    button.innerHTML = maximized ? ICONS.restore : ICONS.maximize;
    const label = maximized ? tr('Restaurar o tamanho') : tr('Expandir na tela toda');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(maximized));
  };
  button.addEventListener('click', () => {
    get()?.toggleMaximize();
    sync();
    onToggle?.();
  });
  sync();
  return button;
}
