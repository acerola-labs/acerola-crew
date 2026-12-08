// 2D camera: center (world px) + zoom (CSS px per world px), with smooth transitions, "sharp" zoom levels (zoom x devicePixelRatio
// whole) and a pixel-aligned offset.
import { ZOOM_MAX, ZOOM_MIN } from './constants.data';
import { type Bounds, type Insets } from './camera-frame.util';
import { snapToLevel, stepLevel, zoomLevels, type SnapDirection } from './camera-zoom.util';

export { OVERVIEW_MARGIN, overviewFrame, renderDpr, type Bounds } from './camera-frame.util';

/** Default duration of a camera move, in ms. */
const DEFAULT_MOVE_MS = 400;
/** Duration of the zoom moves (wheel steps, settling a pinch), in ms. */
const ZOOM_MOVE_MS = 160;
/** Smallest free side (CSS px) a fit zoom is computed for. */
const MIN_FIT_SIDE = 80;
/** Default margin (CSS px) around a rectangle the camera fits. */
const DEFAULT_FIT_MARGIN = 24;
/** How fast the camera catches up with the followed target (higher is quicker). */
const FOLLOW_SPEED = 6;

/** Ease-in-out cubic: 0..1 in, 0..1 out. */
const ease = (progress: number) => (progress < 0.5 ? 4 * progress * progress * progress : 1 - Math.pow(-2 * progress + 2, 3) / 2);

/** An animated move of the camera from one center/zoom to another. */
interface CameraTween {
  fromX: number;
  fromY: number;
  fromZoom: number;
  toX: number;
  toY: number;
  toZoom: number;
  startedAt: number;
  duration: number;
}

/** Clamps one axis: keeps the free span [low, high] inside [start, start + size]; when it fits entirely, centers it. */
function clampAxis(current: number, bounds: { start: number; size: number }, span: { low: number; high: number }): number {
  const { start, size } = bounds;
  if (size <= span.high - span.low) return start + size / 2 - (span.low + span.high) / 2;
  return Math.max(start - span.low, Math.min(start + size - span.high, current));
}

/** The world camera: where it looks, how much it zooms, and the moves between views. */
export class Camera {
  x = 0;
  y = 0;
  zoom = 2;
  viewW = 800;
  viewH = 600;
  dpr = 1;
  /** Dynamic minimum zoom (lets big buildings be framed below 1x). */
  minZoom = ZOOM_MIN;
  bounds: Bounds = { x: 0, y: 0, w: 800, h: 600 };
  follow: string | null = null;
  /** Margins covered by the UI (CSS px): framings use only the free area. */
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private tween: CameraTween | null = null;
  /** Continuous zoom in progress (pinch); when it ends, it snaps to a sharp level. */
  private freeZoom = false;

  /** Sets the size of the view (CSS px) and the pixel density. */
  setView(w: number, h: number, dpr: number): void {
    this.viewW = Math.max(1, w);
    this.viewH = Math.max(1, h);
    this.dpr = dpr || 1;
  }

  /** Whether a move is in progress. */
  get animating(): boolean {
    return this.tween !== null;
  }

  /** Sharp zoom levels: zoom x dpr whole (and half-whole above 2x on dpr 1). */
  levels(): number[] {
    return zoomLevels(this.dpr, this.minZoom);
  }

  /** The sharp level a zoom snaps to. */
  snapZoom(zoom: number, direction: SnapDirection = 'nearest'): number {
    return snapToLevel(this.levels(), zoom, direction);
  }

  /** Next level above/below the current zoom (or the zoom the running move is heading to). */
  stepZoom(steps: number): number {
    return stepLevel(this.levels(), this.tween ? this.tween.toZoom : this.zoom, steps);
  }

  /** Starts a smooth move to a center and zoom; `timing` is the current time in ms and, optionally, the duration (default 400). */
  animateTo(x: number, y: number, zoom: number, ...timing: [now: number, duration?: number]): void {
    const [now, duration = DEFAULT_MOVE_MS] = timing;
    const toZoom = this.limitZoom(zoom);
    this.tween = { fromX: this.x, fromY: this.y, fromZoom: this.zoom, toX: x, toY: y, toZoom, startedAt: now, duration };
  }

  /** Cancels the running move. */
  stop(): void {
    this.tween = null;
  }

  /** Drag: moves by the equivalent in CSS px. */
  panBy(dx: number, dy: number): void {
    this.tween = null;
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp();
  }

  /** Zoom anchored on a screen point (CSS px); `mode` is the current time in ms and whether to animate (default yes). */
  zoomAt(newZoom: number, screenX: number, screenY: number, ...mode: [now: number, animate?: boolean]): void {
    const [now, animate = true] = mode;
    const zoom = this.limitZoom(newZoom);
    const offsetX = screenX - this.viewW / 2;
    const offsetY = screenY - this.viewH / 2;
    const worldX = this.x + offsetX / this.zoom;
    const worldY = this.y + offsetY / this.zoom;
    const nextX = worldX - offsetX / zoom;
    const nextY = worldY - offsetY / zoom;
    if (animate) {
      this.animateTo(nextX, nextY, zoom, now, ZOOM_MOVE_MS);
      return;
    }
    this.tween = null;
    this.x = nextX;
    this.y = nextY;
    this.zoom = zoom;
    this.freeZoom = true;
    this.clamp();
  }

  /** Snaps the continuous zoom (pinch) to the closest sharp level. */
  settle(now: number): void {
    if (!this.freeZoom) return;
    this.freeZoom = false;
    this.zoomAt(this.snapZoom(this.zoom), this.viewW / 2, this.viewH / 2, now, true);
  }

  /** Advances the camera by one frame: the running move or, without one, the follow of a target. */
  update(now: number, followTarget: { x: number; y: number } | null, deltaSeconds: number): void {
    if (this.tween) this.stepTween(now, this.tween);
    else if (followTarget) {
      const catchUp = 1 - Math.exp(-deltaSeconds * FOLLOW_SPEED);
      this.x += (followTarget.x - this.x) * catchUp;
      this.y += (followTarget.y - this.y) * catchUp;
    }
    this.clamp();
  }

  /** Keeps the free area (outside the UI panels) inside the bounds; if it fits entirely, centers it. */
  clamp(): void {
    const { bounds, zoom, insets } = this;
    this.x = clampAxis(
      this.x,
      { start: bounds.x, size: bounds.w },
      { low: (-this.viewW / 2 + insets.left) / zoom, high: (this.viewW / 2 - insets.right) / zoom },
    );
    this.y = clampAxis(
      this.y,
      { start: bounds.y, size: bounds.h },
      { low: (-this.viewH / 2 + insets.top) / zoom, high: (this.viewH / 2 - insets.bottom) / zoom },
    );
  }

  /** Transform for the context in device px, with a whole-number offset (no jitter). */
  transform(): { scale: number; ox: number; oy: number } {
    const scale = this.zoom * this.dpr;
    const offsetX = Math.round((this.viewW * this.dpr) / 2 - this.x * scale);
    const offsetY = Math.round((this.viewH * this.dpr) / 2 - this.y * scale);
    return { scale, ox: offsetX, oy: offsetY };
  }

  /** Where a world point lands on the screen (CSS px). */
  worldToScreen(worldX: number, worldY: number): { x: number; y: number } {
    const { scale, ox: offsetX, oy: offsetY } = this.transform();
    return { x: (worldX * scale + offsetX) / this.dpr, y: (worldY * scale + offsetY) / this.dpr };
  }

  /** Which world point a screen point (CSS px) shows. */
  screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    const { scale, ox: offsetX, oy: offsetY } = this.transform();
    return { x: (screenX * this.dpr - offsetX) / scale, y: (screenY * this.dpr - offsetY) / scale };
  }

  /** Zoom that frames a world rectangle with a margin (CSS px), inside the free area. */
  fitZoom(rect: Bounds, margin = DEFAULT_FIT_MARGIN): number {
    const w = Math.max(MIN_FIT_SIDE, this.viewW - this.insets.left - this.insets.right);
    const h = Math.max(MIN_FIT_SIDE, this.viewH - this.insets.top - this.insets.bottom);
    return Math.min((w - margin * 2) / rect.w, (h - margin * 2) / rect.h);
  }

  /** Camera center that puts the world point (worldX, worldY) in the middle of the free area, for a given zoom. */
  centerFor(worldX: number, worldY: number, zoom: number): { x: number; y: number } {
    return { x: worldX - (this.insets.left - this.insets.right) / 2 / zoom, y: worldY - (this.insets.top - this.insets.bottom) / 2 / zoom };
  }

  /** Keeps a zoom between the lowest allowed (dynamic minimum, never above the default) and the maximum. */
  private limitZoom(zoom: number): number {
    return Math.max(Math.min(this.minZoom, ZOOM_MIN), Math.min(ZOOM_MAX, zoom));
  }

  /** Moves along the running tween up to `now`; ends it when it is done. */
  private stepTween(now: number, tween: CameraTween): void {
    const progress = Math.min(1, (now - tween.startedAt) / tween.duration);
    const eased = ease(progress);
    this.zoom = tween.fromZoom + (tween.toZoom - tween.fromZoom) * eased;
    this.x = tween.fromX + (tween.toX - tween.fromX) * eased;
    this.y = tween.fromY + (tween.toY - tween.fromY) * eased;
    if (progress >= 1) this.tween = null;
  }
}
