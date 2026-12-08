// Free area of the office: the part of the screen that no UI panel covers.
// It measures the top bar, sidebar, drawer and feed and tells the world (setViewInsets) so that the overview and the
// focus (agent, room, follow) frame only what is visible. The same area becomes CSS variables
// (--free-top/right/bottom/left) to place the empty state and the toasts.
//
// Interaction details:
// - a drawer opened by a click on the canvas only changes the framing after the double click window
//   (otherwise the camera moves between the 1st and the 2nd click and the double click misses the target); during that
//   interval the drawer also lets clicks through to the canvas;
// - when the selection was opened "with focus" (list, feed, toast, Center, double click), the focus is redone at
//   every change of the free area, until the user moves the camera.
import type { Selection, ViewInsets, WorldApi } from '../world/api.module';
import { CameraGestures } from './viewport-gestures.component';
import { computeInsets, sameInsets, sameSelection, toastPlace, type PanelFlags, type PanelGeometry } from './viewport-geometry.util';

export { computeInsets, INSET_GAP, MIN_FREE, sameInsets, sameSelection } from './viewport-geometry.util';
export type { PanelFlags, PanelGeometry } from './viewport-geometry.util';

/** Double click window: a drawer opened by the 1st click only changes the framing after it. */
export const DBLCLICK_GUARD_MS = 380;
/** Time of the world camera animation (+ slack) before checking that the agent stayed visible. */
const CAMERA_SETTLE_MS = 480;

/** The panels the free area measures. */
export interface FreeAreaPanels {
  root: HTMLElement;
  topbar: HTMLElement;
  sidebar: HTMLElement;
  drawer: HTMLElement;
  feed: HTMLElement;
}

/** `follow: 'option'` follows the "follow selected" option at that moment; `true` = double click (always follows). */
type FocusIntent = { sel: NonNullable<Selection>; follow: boolean | 'option' };

/** Invisible probes that resolve CSS variables (which change by media query) into px. */
interface Probes {
  root: HTMLElement;
  feedOpen: HTMLElement;
  feedClosed: HTMLElement;
  gap: HTMLElement;
}

/** Builds the probes, without waiting for the transitions. */
function createProbes(): Probes {
  const span = (className: string) => {
    const probe = document.createElement('span');
    probe.className = className;
    return probe;
  };
  const feedOpen = span('ui-probe__feed-open');
  const feedClosed = span('ui-probe__feed-closed');
  const gap = span('ui-probe__gap');
  const root = document.createElement('div');
  root.className = 'ui-probe';
  root.setAttribute('aria-hidden', 'true');
  root.append(feedOpen, feedClosed, gap);
  return { root, feedOpen, feedClosed, gap };
}

/** Measures what the panels cover and keeps the world and the CSS variables in sync with it. */
export class FreeArea {
  private applied: ViewInsets | null = null;
  private readonly probes = createProbes();
  private guardTimer: ReturnType<typeof setTimeout> | null = null;
  private checkTimer: ReturnType<typeof setTimeout> | null = null;
  private intent: FocusIntent | null = null;
  private toastKey = '';
  private frame = 0;

  constructor(
    private readonly world: WorldApi,
    private readonly panels: FreeAreaPanels,
    private readonly flags: () => PanelFlags,
  ) {
    panels.root.append(this.probes.root);
    addEventListener('resize', () => this.schedule());
    // The feed width/position animates when panels open/close: places the toasts again at the end of the transition.
    panels.feed.addEventListener('transitionend', (event) => {
      if (event.target === panels.feed) this.schedule();
    });
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => this.schedule());
      for (const target of [panels.topbar, this.probes.feedOpen, this.probes.gap, panels.sidebar, panels.drawer]) observer.observe(target);
    }
    new CameraGestures({
      onDoubleActivate: () => this.onDoubleActivate(),
      onCameraTouched: () => (this.intent = null),
    });
  }

  /** Margins currently reported to the world. */
  get insets(): ViewInsets {
    return this.applied ?? { top: 0, right: 0, bottom: 0, left: 0 };
  }

  /** The drawer is in the double click interval (it does not count as covered area yet). */
  get guarding(): boolean {
    return this.guardTimer !== null;
  }

  /** Recomputes on the next frame (several events in the same frame become one measurement). */
  schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.sync();
    });
  }

  /**
   * Measures, tells the world and updates the CSS variables if something changed.
   * `refocus: false` when the caller will focus right after (the focus already uses the new margins).
   */
  sync(options: { refocus?: boolean } = {}): void {
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    const flags = this.flags();
    const geometry = this.measure();
    const insets = computeInsets(geometry, { ...flags, drawer: flags.drawer && !this.guarding });
    this.placeToasts(insets, geometry);
    if (sameInsets(this.applied, insets)) return;
    this.applied = insets;
    const style = this.panels.root.style;
    style.setProperty('--free-top', `${insets.top}px`);
    style.setProperty('--free-right', `${insets.right}px`);
    style.setProperty('--free-bottom', `${insets.bottom}px`);
    style.setProperty('--free-left', `${insets.left}px`);
    try {
      this.world.setViewInsets?.(insets);
    } catch (error) {
      console.error('[ui] setViewInsets failed', error);
    }
    if (options.refocus !== false) this.refocus();
  }

  /** Writes the toast placement variables when it changed. */
  private placeToasts(insets: ViewInsets, geometry: PanelGeometry): void {
    const feed = this.panels.feed;
    const place = toastPlace(insets, geometry, feed.offsetLeft + feed.offsetWidth);
    const key = `${place.bottom}|${place.width}`;
    if (key === this.toastKey) return;
    this.toastKey = key;
    this.panels.root.style.setProperty('--toast-bottom', `${place.bottom}px`);
    this.panels.root.style.setProperty('--toast-w', `${Math.round(place.width)}px`);
  }

  // ---------------------------------------------------------------- focus

  /** The selection was opened with focus (list, feed, toast, Center): the focus is redone when the area changes. */
  setIntent(sel: NonNullable<Selection>, follow: boolean | 'option' = 'option'): void {
    this.intent = { sel, follow };
  }

  /** Forgets the kept focus. */
  clearIntent(): void {
    this.intent = null;
  }

  /** The selection changed outside the UI (click on the canvas, an agent that left). */
  selectionChangedExternally(previous: Selection, sel: Selection): void {
    if (this.intent && !sameSelection(this.intent.sel, sel)) this.intent = null;
    if (!previous && sel) this.beginGuard();
    else if (!sel) this.endGuard(false);
  }

  /** Selection made by the UI: the drawer counts right away (the focus that follows already uses the right area). */
  selectingFromUi(): void {
    this.endGuard(false);
  }

  private refocus(): void {
    const intent = this.intent;
    if (!intent || !sameSelection(intent.sel, this.world.getSelection())) return;
    if (intent.sel.type === 'agent')
      this.world.focusAgent(intent.sel.id, { follow: intent.follow === 'option' ? this.world.getOptions().followSelected : intent.follow });
    else this.world.focusRoom(intent.sel.id);
  }

  // ---------------------------------------------------------------- double click window

  private beginGuard(): void {
    this.endGuard(false);
    this.panels.drawer.classList.add('is-opening');
    this.guardTimer = setTimeout(() => this.endGuard(true), DBLCLICK_GUARD_MS);
  }

  private endGuard(check: boolean): void {
    if (this.guardTimer === null) return;
    clearTimeout(this.guardTimer);
    this.guardTimer = null;
    this.panels.drawer.classList.remove('is-opening');
    this.sync();
    if (check) this.ensureVisibleSoon();
  }

  /** After the camera settles: if the selected agent ended up outside the free area, moves the camera to it. */
  private ensureVisibleSoon(): void {
    if (this.checkTimer) clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => {
      this.checkTimer = null;
      const sel = this.world.getSelection();
      if (sel?.type !== 'agent' || this.intent) return;
      if (!this.isVisible(this.world.screenPositionOf(sel.id)))
        this.world.focusAgent(sel.id, { follow: this.world.getOptions().followSelected });
    }, CAMERA_SETTLE_MS);
  }

  /** The screen point lies inside the free area. */
  private isVisible(point: { x: number; y: number } | null | undefined): boolean {
    const insets = this.insets;
    return (
      !!point &&
      point.x >= insets.left &&
      point.x <= innerWidth - insets.right &&
      point.y >= insets.top &&
      point.y <= innerHeight - insets.bottom
    );
  }

  /** Double click/tap on the canvas: the world already focused the target; the UI keeps that focus. */
  private onDoubleActivate(): void {
    const sel = this.world.getSelection();
    if (!sel) return;
    // Double click on an agent = focus and follow; on a room = frame the room.
    this.intent = { sel, follow: sel.type === 'agent' };
    if (this.guarding) this.endGuard(false);
  }

  // ---------------------------------------------------------------- measuring

  /** Layout positions (offset*), which ignore the transform of the open/close animations. */
  private measure(): PanelGeometry {
    const { topbar, sidebar, drawer } = this.panels;
    const width = innerWidth;
    return {
      vw: width,
      vh: innerHeight,
      topBottom: topbar.offsetTop + topbar.offsetHeight,
      sideRight: sidebar.offsetLeft + sidebar.offsetWidth,
      drawerLeft: drawer.offsetLeft,
      drawerTop: drawer.offsetTop,
      drawerSheet: drawer.offsetWidth >= width - 40 && drawer.offsetTop > topbar.offsetHeight + 40,
      feedOpenH: this.probes.feedOpen.offsetHeight,
      feedClosedH: this.probes.feedClosed.offsetHeight,
      feedMargin: this.probes.gap.offsetWidth,
    };
  }
}
