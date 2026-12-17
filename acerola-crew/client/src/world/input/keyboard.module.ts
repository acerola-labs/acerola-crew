// Keyboard input of the world: arrows/WASD pan the camera, +/- zoom, 0 shows the whole building.
import type { Camera } from '../camera/camera.module';
import type { InputHandlers } from './input.type';

/** Pan distance of one key press, in CSS px. */
const PAN_KEY_STEP = 90;

/** Pan direction (CSS px) of each key that moves the camera. */
const PAN_KEYS: ReadonlyMap<string, readonly [number, number]> = new Map([
  ['ArrowLeft', [PAN_KEY_STEP, 0]],
  ['a', [PAN_KEY_STEP, 0]],
  ['A', [PAN_KEY_STEP, 0]],
  ['ArrowRight', [-PAN_KEY_STEP, 0]],
  ['d', [-PAN_KEY_STEP, 0]],
  ['D', [-PAN_KEY_STEP, 0]],
  ['ArrowUp', [0, PAN_KEY_STEP]],
  ['w', [0, PAN_KEY_STEP]],
  ['W', [0, PAN_KEY_STEP]],
  ['ArrowDown', [0, -PAN_KEY_STEP]],
  ['s', [0, -PAN_KEY_STEP]],
  ['S', [0, -PAN_KEY_STEP]],
]);

/** The command each non-pan key runs. */
const COMMAND_KEYS: ReadonlyMap<string, (handlers: InputHandlers) => void> = new Map([
  ['+', (handlers: InputHandlers) => handlers.zoomStep(1)],
  ['=', (handlers: InputHandlers) => handlers.zoomStep(1)],
  ['-', (handlers: InputHandlers) => handlers.zoomStep(-1)],
  ['_', (handlers: InputHandlers) => handlers.zoomStep(-1)],
  ['0', (handlers: InputHandlers) => handlers.overview()],
]);

/** Whether an element is a form field or a radio: the arrows belong to it, not to the camera. */
function isFormControl(target: HTMLElement): boolean {
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.getAttribute?.('role') === 'radio';
}

/** Whether a modal dialog or popover is open, or the keyboard focus is inside one. */
export function modalOpen(target: HTMLElement | null): boolean {
  if (target?.closest?.('dialog, [popover], [role="dialog"], [aria-modal="true"]')) return true;
  if (typeof document === 'undefined') return false;
  // A closed <dialog> stays in the DOM (with whatever attributes it has): only the open one counts.
  if (document.querySelector('dialog[open], :not(dialog)[aria-modal="true"]')) return true;
  try {
    return !!document.querySelector(':popover-open');
  } catch {
    // browser without :popover-open support
    return false;
  }
}

/** Whether a modifier is held or something already handled the key. */
function keyIsHandledOrModified(event: KeyboardEvent): boolean {
  return event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey;
}

/** Whether the handlers say the camera keyboard is off (the scene is hidden, or the visitor uses the keys). */
function cameraKeysAreOff(handlers: InputHandlers): boolean {
  return (!!handlers.active && !handlers.active()) || (!!handlers.keys && !handlers.keys());
}

/** Whether the keyboard belongs to something else right now (a modifier, the hidden scene, a field, a modal). */
function keyboardIsElsewhere(event: KeyboardEvent, handlers: InputHandlers): boolean {
  if (keyIsHandledOrModified(event) || cameraKeysAreOff(handlers)) return true;
  const target = event.target as HTMLElement | null;
  // A field or radio in focus (replay speed): the arrows are the control's, not the camera's.
  if (target && isFormControl(target)) return true;
  // A modal/popover open (help, settings...): the keyboard is its, not the camera's.
  return modalOpen(target);
}

/** Builds the `keydown` listener that drives the camera and the view commands. */
export function createKeyHandler(camera: Camera, handlers: InputHandlers): (event: KeyboardEvent) => void {
  return (event) => {
    if (keyboardIsElsewhere(event, handlers)) return;
    const pan = PAN_KEYS.get(event.key);
    if (pan) {
      event.preventDefault();
      handlers.interact();
      camera.panBy(pan[0], pan[1]);
      return;
    }
    const command = COMMAND_KEYS.get(event.key);
    if (!command) return;
    command(handlers);
    event.preventDefault();
  };
}
