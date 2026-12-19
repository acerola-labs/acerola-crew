// Geometry of the free area (ui/viewport.component.ts): how much of the screen the panels cover, as pure functions
// tested in ui/viewport.component.test.ts.
import type { Selection, ViewInsets } from '../../world/api.module';

/** Gap between the panel edge and the framed content (CSS px). */
export const INSET_GAP = 8;
/** Smallest free area: on tiny screens the panels give way so the world stays usable. */
export const MIN_FREE = 120;

/** Final geometry of the panels (without the open/close transitions), in CSS px relative to the viewport. */
export interface PanelGeometry {
  vw: number;
  vh: number;
  /** Bottom edge of the top bar. */
  topBottom: number;
  /** Right edge of the open sidebar. */
  sideRight: number;
  /** Left edge of the open drawer. */
  drawerLeft: number;
  /** Top edge of the open drawer. */
  drawerTop: number;
  /** Drawer as a bottom sheet (phone) instead of a column on the right. */
  drawerSheet: boolean;
  /** Height of the open feed. */
  feedOpenH: number;
  /** Height of the collapsed feed. */
  feedClosedH: number;
  /** Distance from the feed to the bottom edge. */
  feedMargin: number;
}

/** Which panels are open right now. */
export interface PanelFlags {
  sidebar: boolean;
  feed: boolean;
  drawer: boolean;
  /** Narrow screen: the sidebar becomes an overlay drawer (with a dark backdrop) and does not count as covered area. */
  narrow: boolean;
}

/** Shrinks two opposite margins proportionally so that at least MIN_FREE of `total` stays free. */
function shrinkPair(first: number, second: number, total: number): [number, number] {
  const free = total - first - second;
  if (free >= MIN_FREE || first + second <= 0) return [first, second];
  const room = Math.max(0, total - MIN_FREE);
  const factor = room / (first + second);
  return [Math.floor(first * factor), Math.floor(second * factor)];
}

/** Margins covered by the UI (pure: tested in viewport.component.test.ts). */
export function computeInsets(geometry: PanelGeometry, flags: PanelFlags, gap = INSET_GAP): ViewInsets {
  const top = Math.max(0, geometry.topBottom) + gap;
  const left = flags.sidebar && !flags.narrow ? Math.max(0, geometry.sideRight) + gap : 0;
  const right = flags.drawer && !geometry.drawerSheet ? Math.max(0, geometry.vw - geometry.drawerLeft) + gap : 0;
  const feedHeight = flags.feed ? geometry.feedOpenH : geometry.feedClosedH;
  let bottom = feedHeight > 0 ? feedHeight + geometry.feedMargin + gap : 0;
  if (flags.drawer && geometry.drawerSheet) bottom = Math.max(bottom, geometry.vh - geometry.drawerTop + gap);
  const [shrunkLeft, shrunkRight] = shrinkPair(left, right, geometry.vw);
  const [shrunkTop, shrunkBottom] = shrinkPair(top, bottom, geometry.vh);
  return { top: Math.round(shrunkTop), right: Math.round(shrunkRight), bottom: Math.round(shrunkBottom), left: Math.round(shrunkLeft) };
}

/** True when both insets agree within less than 1 px on every side. */
export function sameInsets(previous: ViewInsets | null, next: ViewInsets): boolean {
  return (
    !!previous &&
    Math.abs(previous.top - next.top) < 1 &&
    Math.abs(previous.right - next.right) < 1 &&
    Math.abs(previous.bottom - next.bottom) < 1 &&
    Math.abs(previous.left - next.left) < 1
  );
}

/** True when both selections point at the same thing. */
export function sameSelection(first: Selection, second: Selection): boolean {
  return first === second || (!!first && !!second && first.type === second.type && first.id === second.id);
}

/** Default and minimum width of the toasts (CSS px). */
const TOAST_W = 344;
const TOAST_MIN_W = 280;
const TOAST_NARROW_W = 240;

/** Where the toasts go: their distance from the bottom and their width. */
export interface ToastPlace {
  bottom: number;
  width: number;
}

/**
 * Toasts go in the bottom right corner, beside the feed, when there is room there (outside the framed building);
 * otherwise right above the feed / the details sheet. Always to the left of the drawer. `feedEnd` is the right edge of the feed.
 */
export function toastPlace(insets: ViewInsets, geometry: PanelGeometry, feedEnd: number): ToastPlace {
  const right = Math.max(geometry.feedMargin, insets.right);
  const beside = geometry.vw - right - feedEnd - geometry.feedMargin;
  const corner = !geometry.drawerSheet && beside >= TOAST_MIN_W;
  if (corner) return { bottom: geometry.feedMargin, width: Math.min(TOAST_W, beside) };
  const room = geometry.vw - right - Math.max(geometry.feedMargin, insets.left);
  return { bottom: insets.bottom, width: Math.min(TOAST_W, Math.max(TOAST_NARROW_W, room)) };
}
