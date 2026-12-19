// Camera gestures on the canvas, watched by the free area (ui/viewport.component.ts): a double click or double tap
// focuses the target, and anything that moves the camera (drag, pinch, wheel, camera keys) means the user took over.

/** What the free area does when a gesture happens. */
export interface GestureHandlers {
  /** Double click / double tap on the canvas: the world already focused the target; the UI keeps that focus. */
  onDoubleActivate(): void;
  /** The user moved the camera: the kept focus is dropped. */
  onCameraTouched(): void;
}

const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_PX = 24;
const DRAG_PX = 6;
const CAMERA_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'a',
  'A',
  'd',
  'D',
  'w',
  'W',
  's',
  'S',
  '+',
  '=',
  '-',
  '_',
  '0',
  'o',
  'O',
]);

/** Where a pointer went down on the canvas. */
interface PointerStart {
  x: number;
  y: number;
  id: number;
}

/** Where and when the last touch tap happened. */
interface Tap {
  time: number;
  x: number;
  y: number;
}

const isCanvas = (target: EventTarget | null): target is HTMLCanvasElement => target instanceof HTMLCanvasElement;

/** The target is a field the user is typing in. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** Watches the window for the camera gestures that matter to the free area. */
export class CameraGestures {
  private down: PointerStart | null = null;
  private lastTap: Tap = { time: 0, x: 0, y: 0 };

  constructor(private readonly handlers: GestureHandlers) {
    addEventListener('dblclick', (event) => isCanvas(event.target) && this.handlers.onDoubleActivate());
    addEventListener('pointerdown', (event) => this.onPointerDown(event), true);
    addEventListener('pointermove', (event) => this.onPointerMove(event), true);
    addEventListener('pointerup', (event) => this.onPointerUp(event), true);
    addEventListener('wheel', (event) => isCanvas(event.target) && this.handlers.onCameraTouched(), { capture: true, passive: true });
    addEventListener('keydown', (event) => this.onKey(event), true);
  }

  private onPointerDown(event: PointerEvent): void {
    this.down = isCanvas(event.target) ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.down || event.buttons === 0) return;
    if (Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y) <= DRAG_PX) return;
    // Dragged (or pinched): the user took over the camera.
    this.handlers.onCameraTouched();
    this.down = null;
    this.lastTap.time = 0;
  }

  private onPointerUp(event: PointerEvent): void {
    const start = this.down;
    this.down = null;
    if (!start || !isCanvas(event.target) || event.pointerType === 'mouse') return;
    // Double tap (the browser does not fire dblclick for touch with touch-action: none).
    const now = performance.now();
    const closeInTime = now - this.lastTap.time < DOUBLE_TAP_MS;
    if (closeInTime && Math.hypot(event.clientX - this.lastTap.x, event.clientY - this.lastTap.y) < DOUBLE_TAP_PX) {
      this.lastTap.time = 0;
      // The world handles the tap in the same event: wait for it to apply the selection/focus.
      queueMicrotask(() => this.handlers.onDoubleActivate());
    } else this.lastTap = { time: now, x: event.clientX, y: event.clientY };
  }

  private onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
    if (CAMERA_KEYS.has(event.key)) this.handlers.onCameraTouched();
  }
}
