// Input: drag (mouse/touch), wheel/pinch (zoom at the cursor), click/double click and keyboard.
import type { Camera } from './camera.module';
import { createKeyHandler } from './input-keyboard.module';
import { createPointerListeners, localPointOf } from './input-pointer.module';
import { createWheelInput } from './input-wheel.module';
import type { InputHandlers } from './input.type';

export { modalOpen } from './input-keyboard.module';
export type { Hit, InputHandlers } from './input.type';

/** Attaches drag, pinch, wheel and keyboard input to a canvas; returns the function that detaches everything. */
export function attachInput(canvas: HTMLCanvasElement, camera: Camera, handlers: InputHandlers): () => void {
  canvas.style.touchAction = 'none';
  canvas.style.cursor = 'grab';
  const pointer = createPointerListeners(canvas, camera, handlers);
  const wheel = createWheelInput(camera, handlers, (event) => localPointOf(canvas, event));
  const onKey = createKeyHandler(camera, handlers);

  canvas.addEventListener('pointerdown', pointer.onDown);
  canvas.addEventListener('pointermove', pointer.onMove);
  canvas.addEventListener('pointerup', pointer.onUp);
  canvas.addEventListener('pointercancel', pointer.onCancel);
  canvas.addEventListener('pointerleave', pointer.onLeave);
  canvas.addEventListener('dblclick', pointer.onDoubleClick);
  canvas.addEventListener('wheel', wheel.onWheel, { passive: false });
  window.addEventListener('keydown', onKey);
  return () => {
    canvas.removeEventListener('pointerdown', pointer.onDown);
    canvas.removeEventListener('pointermove', pointer.onMove);
    canvas.removeEventListener('pointerup', pointer.onUp);
    canvas.removeEventListener('pointercancel', pointer.onCancel);
    canvas.removeEventListener('pointerleave', pointer.onLeave);
    canvas.removeEventListener('dblclick', pointer.onDoubleClick);
    canvas.removeEventListener('wheel', wheel.onWheel);
    window.removeEventListener('keydown', onKey);
    wheel.dispose();
  };
}
