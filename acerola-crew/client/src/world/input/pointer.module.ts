// Pointer input of the world: drag to pan (mouse and touch), two-finger pinch, click and double tap.
import type { Camera } from '../camera/camera.module';
import type { InputHandlers, ScreenPoint } from './input.type';

/** Distance (CSS px) the pointer must travel before a press becomes a drag. */
const DRAG_THRESHOLD = 5;
/** Longest gap (ms) between two taps that still makes a double tap. */
const DOUBLE_TAP_MS = 320;
/** Farthest apart (CSS px) two taps can land and still make a double tap. */
const DOUBLE_TAP_DISTANCE = 24;

/** A two-finger gesture: the starting finger distance and zoom, and the last midpoint. */
interface Pinch {
  dist: number;
  zoom: number;
  cx: number;
  cy: number;
}

/** What the pointer listeners share. */
interface PointerState {
  pointers: Map<number, ScreenPoint>;
  down: ScreenPoint;
  dragging: boolean;
  pinch: Pinch | null;
  lastTap: { t: number; x: number; y: number };
}

/** Everything one pointer listener needs. */
interface PointerContext {
  canvas: HTMLCanvasElement;
  camera: Camera;
  handlers: InputHandlers;
  state: PointerState;
}

/** The pointer listeners the canvas registers. */
export interface PointerListeners {
  onDown: (event: PointerEvent) => void;
  onMove: (event: PointerEvent) => void;
  onUp: (event: PointerEvent) => void;
  onCancel: (event: PointerEvent) => void;
  onLeave: () => void;
  onDoubleClick: (event: MouseEvent) => void;
}

/** Where a pointer, wheel or mouse event landed, in canvas CSS px. */
export function localPointOf(canvas: HTMLCanvasElement, event: { clientX: number; clientY: number }): ScreenPoint {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/** Distance and midpoint of the first two active pointers. */
function pinchMetrics(pointers: Map<number, ScreenPoint>): { dist: number; cx: number; cy: number } {
  const [first, second] = [...pointers.values()];
  return { dist: Math.hypot(first.x - second.x, first.y - second.y) || 1, cx: (first.x + second.x) / 2, cy: (first.y + second.y) / 2 };
}

/** A second finger went down: starts the pinch. */
function startPinch({ camera, handlers, state }: PointerContext): void {
  const { dist, cx, cy } = pinchMetrics(state.pointers);
  state.pinch = { dist, zoom: camera.zoom, cx, cy };
  state.dragging = true;
  handlers.interact();
}

/** A pointer went down: tracks it, and starts a press or a pinch. */
function pointerDown(context: PointerContext, event: PointerEvent): void {
  const { canvas, state } = context;
  if (event.button !== 0 && event.pointerType === 'mouse') return;
  const point = localPointOf(canvas, event);
  state.pointers.set(event.pointerId, point);
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // pointer already released
  }
  if (state.pointers.size === 1) {
    state.down = point;
    state.dragging = false;
  } else if (state.pointers.size === 2) startPinch(context);
}

/** Two fingers moved: pans by the midpoint and zooms by the change of distance. */
function movePinch({ camera, state }: PointerContext, pinch: Pinch): void {
  const { dist, cx, cy } = pinchMetrics(state.pointers);
  camera.panBy(cx - pinch.cx, cy - pinch.cy);
  camera.zoomAt(pinch.zoom * (dist / pinch.dist), cx, cy, Date.now(), false);
  pinch.cx = cx;
  pinch.cy = cy;
}

/** One pointer moved while pressed: past the threshold it becomes a drag that pans the camera. */
function moveDrag({ canvas, camera, handlers, state }: PointerContext, point: ScreenPoint, previous: ScreenPoint): void {
  if (!state.dragging && Math.hypot(point.x - state.down.x, point.y - state.down.y) > DRAG_THRESHOLD) {
    state.dragging = true;
    canvas.style.cursor = 'grabbing';
    handlers.interact();
  }
  if (state.dragging) camera.panBy(point.x - previous.x, point.y - previous.y);
}

/** A pointer moved: hovers when nothing is pressed, otherwise pinches or drags. */
function pointerMove(context: PointerContext, event: PointerEvent): void {
  const { canvas, handlers, state } = context;
  const point = localPointOf(canvas, event);
  const previous = state.pointers.get(event.pointerId);
  if (!previous) {
    if (event.pointerType === 'mouse') handlers.hover(point.x, point.y, true);
    return;
  }
  state.pointers.set(event.pointerId, point);
  if (state.pinch && state.pointers.size >= 2) movePinch(context, state.pinch);
  else moveDrag(context, point, previous);
}

/** Reports a tap or click; a second touch tap close in time and place is a double tap. */
function finishTap({ handlers, state }: PointerContext, event: PointerEvent, point: ScreenPoint): void {
  const hit = handlers.pick(point.x, point.y);
  if (event.pointerType !== 'mouse') {
    const now = performance.now();
    const { lastTap } = state;
    if (now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(point.x - lastTap.x, point.y - lastTap.y) < DOUBLE_TAP_DISTANCE) {
      handlers.doubleClick(hit);
      state.lastTap = { t: 0, x: 0, y: 0 };
      return;
    }
    state.lastTap = { t: now, x: point.x, y: point.y };
  }
  handlers.click(hit, point);
}

/** A pointer went up: ends a pinch, a drag or a press (which is a click or tap). */
function pointerUp(context: PointerContext, event: PointerEvent): void {
  const { canvas, camera, state } = context;
  const point = localPointOf(canvas, event);
  if (!state.pointers.delete(event.pointerId)) return;
  if (state.pinch && state.pointers.size < 2) {
    state.pinch = null;
    camera.settle(Date.now());
    return;
  }
  if (state.pointers.size > 0) return;
  canvas.style.cursor = 'grab';
  if (state.dragging) {
    state.dragging = false;
    return;
  }
  finishTap(context, event, point);
}

/** The system took the pointer away: forgets it and ends any gesture left without fingers. */
function pointerCancel({ canvas, state }: PointerContext, event: PointerEvent): void {
  state.pointers.delete(event.pointerId);
  if (state.pointers.size < 2) state.pinch = null;
  if (!state.pointers.size) {
    state.dragging = false;
    canvas.style.cursor = 'grab';
  }
}

/** Builds the pointer listeners of a canvas, driving a camera and reporting to the handlers. */
export function createPointerListeners(canvas: HTMLCanvasElement, camera: Camera, handlers: InputHandlers): PointerListeners {
  const state: PointerState = { pointers: new Map(), down: { x: 0, y: 0 }, dragging: false, pinch: null, lastTap: { t: 0, x: 0, y: 0 } };
  const context: PointerContext = { canvas, camera, handlers, state };
  return {
    onDown: (event) => pointerDown(context, event),
    onMove: (event) => pointerMove(context, event),
    onUp: (event) => pointerUp(context, event),
    onCancel: (event) => pointerCancel(context, event),
    onLeave: () => handlers.hover(0, 0, false),
    onDoubleClick: (event) => {
      const point = localPointOf(canvas, event);
      handlers.doubleClick(handlers.pick(point.x, point.y));
    },
  };
}
