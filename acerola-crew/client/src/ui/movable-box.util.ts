// Geometry and storage of the movable windows (ui/movable.component.ts): the box of a window, how it is kept on screen,
// how pulling an edge changes it and how it is saved in the browser. The functions here have no DOM in them.

/** How much of the window must stay visible on screen. */
export const KEEP_VISIBLE = 80;
/** Smallest width of a window. */
export const MIN_W = 300;
/** Smallest height of a window. */
export const MIN_H = 160;
/** Gap kept between the bottom of a window and the bottom of the screen. */
const BOTTOM_GAP = 8;

/** Edges and corners that resize: n/s move the top/bottom, e/w the right/left. */
export const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
/** One of the edges and corners that resize. */
export type Edge = (typeof EDGES)[number];

/** Position and size of a window, in CSS px. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Pointer movement since the resize started. */
export interface Delta {
  dx: number;
  dy: number;
}

/** The size of the screen and the lowest the top of a window may go. */
export interface ScreenLimits {
  width: number;
  height: number;
  minTop: number;
}

/** The box after pulling `edge` by `delta` from `start`. `minTop` is read only when the top edge moves. */
export function resizedBox(edge: Edge, start: Box, delta: Delta, minTop: () => number): Box {
  const box = { ...start };
  if (edge.includes('e')) box.w = Math.max(MIN_W, start.w + delta.dx);
  if (edge.includes('s')) box.h = Math.max(MIN_H, start.h + delta.dy);
  if (edge.includes('w')) {
    box.w = Math.max(MIN_W, start.w - delta.dx);
    box.x = start.x + start.w - box.w;
  }
  if (edge.includes('n')) {
    // Stops at the top limit: past it, the bottom edge would go down.
    box.h = Math.max(MIN_H, Math.min(start.h - delta.dy, start.y + start.h - minTop()));
    box.y = start.y + start.h - box.h;
  }
  return box;
}

/** Keeps a piece of the window (and its bar) inside the screen. */
export function fitBox(box: Box, screen: ScreenLimits): Box {
  const w = Math.max(MIN_W, Math.min(box.w, screen.width));
  const x = Math.min(screen.width - KEEP_VISIBLE, Math.max(KEEP_VISIBLE - w, box.x));
  // The top limit wins over the bottom one: in a window that is too short, the bar stays reachable.
  const y = Math.max(screen.minTop, Math.min(screen.height - MIN_H, box.y));
  // The height shrinks so the window does not pass the bottom edge.
  const h = Math.max(MIN_H, Math.min(box.h, screen.height - y - BOTTOM_GAP));
  return { x, y, w, h };
}

/** The box saved under `key`, or null when there is none (or it is not a valid box). */
export function loadBox(key: string): Box | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Box> | null;
    if (saved && [saved.x, saved.y, saved.w, saved.h].every((value) => typeof value === 'number' && Number.isFinite(value)))
      return saved as Box;
  } catch {
    // no storage
  }
  return null;
}

/** Saves the box under `key` (null forgets it). */
export function saveBox(key: string, box: Box | null): void {
  try {
    if (box)
      localStorage.setItem(key, JSON.stringify({ x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) }));
    else localStorage.removeItem(key);
  } catch {
    // no storage
  }
}

/** A resize in progress: the pointer, the edge, where it started and the box then. */
export interface Sizing {
  id: number;
  edge: Edge;
  startX: number;
  startY: number;
  start: Box;
}

/** A drag in progress: the pointer, where it grabbed the window and where it started. */
export interface Dragging {
  id: number;
  grabX: number;
  grabY: number;
  startX: number;
  startY: number;
  moving: boolean;
}
