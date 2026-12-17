// Mouse wheel and trackpad pinch input of the world: wheel steps between zoom levels, a pinch zooms continuously.
import type { Camera } from '../camera/camera.module';
import type { InputHandlers, ScreenPoint } from './input.type';

/** `deltaMode` 1 (lines) to px. */
const LINE_DELTA_PX = 33;
/** `deltaMode` 2 (pages) to px. */
const PAGE_DELTA_PX = 400;
/** Accumulated wheel delta (px) that makes one zoom step. */
const WHEEL_STEP_PX = 50;
/** Zoom change per px of trackpad-pinch delta (exponential). */
const PINCH_ZOOM_RATE = 0.012;
/** Quiet time (ms) after the last pinch event before the zoom snaps to a sharp level. */
const PINCH_SETTLE_MS = 180;

/** Wheel delta in px, whatever unit the browser reported it in. */
const DELTA_TO_PX: Record<number, number> = { 0: 1, 1: LINE_DELTA_PX, 2: PAGE_DELTA_PX };

/** The wheel listener and the cleanup that cancels its pending timer. */
export interface WheelInput {
  onWheel: (event: WheelEvent) => void;
  dispose: () => void;
}

/** Builds the `wheel` listener: with Ctrl (trackpad pinch) a continuous zoom, otherwise steps between zoom levels. */
export function createWheelInput(camera: Camera, handlers: InputHandlers, localPoint: (event: WheelEvent) => ScreenPoint): WheelInput {
  let accumulated = 0;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;

  const pinchZoom = (delta: number, anchor: ScreenPoint) => {
    // trackpad pinch: continuous zoom, snaps to a sharp level when it stops
    camera.zoomAt(camera.zoom * Math.exp(-delta * PINCH_ZOOM_RATE), anchor.x, anchor.y, Date.now(), false);
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => camera.settle(Date.now()), PINCH_SETTLE_MS);
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const anchor = localPoint(event);
    handlers.interact();
    const delta = event.deltaY * (DELTA_TO_PX[event.deltaMode] ?? 1);
    if (event.ctrlKey) {
      pinchZoom(delta, anchor);
      return;
    }
    accumulated += delta;
    if (Math.abs(accumulated) >= WHEEL_STEP_PX) {
      handlers.zoomStep(accumulated < 0 ? 1 : -1, anchor.x, anchor.y);
      accumulated = 0;
    }
  };

  return {
    onWheel,
    dispose: () => {
      if (settleTimer) clearTimeout(settleTimer);
    },
  };
}
