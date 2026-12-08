// Wires the browser's events to the world: pointer and keyboard input (through input.component), the context menu, the window
// size and the tab visibility.
import { attachInput } from './input.component';
import type { Hit } from './input.type';
import type { WorldLoop } from './world-loop.module';
import { focusAgent, focusRoom, zoomStep } from './world-focus.module';
import { pick, roomAtWorld, setHover, setSelection } from './world-selection.module';
import type { WorldState } from './world-state.type';
import { visitClick } from './world-visit.module';
import { overview, resize } from './world-view.module';

/** Registers that the user did something: the loop keeps the monitor's pace for a while and wakes up if it was sleeping. */
function markInput(state: WorldState, loop: WorldLoop): void {
  state.loop.lastInputAt = performance.now();
  loop.wake();
}

/** A double click: an agent is selected and followed, a room is framed. */
function doubleClick(state: WorldState, hit: Hit): void {
  if (hit?.type === 'agent') {
    setSelection(state, hit);
    focusAgent(state, hit.id, { follow: true });
  } else if (hit?.type === 'room') focusRoom(state, hit.id);
}

/** The user took the camera: it stops following and stops its flight. */
function takeCamera(state: WorldState, loop: WorldLoop): void {
  state.framing.userMoved = true;
  markInput(state, loop);
  state.camera.follow = null;
  state.camera.stop();
}

/** Pointer, wheel, touch and keyboard input on the canvas. Returns the function that detaches it. */
export function attachWorldInput(state: WorldState, loop: WorldLoop): () => void {
  const detach = attachInput(state.canvas, state.camera, {
    pick: (screenX, screenY) => pick(state, screenX, screenY),
    click: (hit, point) => (state.visitMode ? visitClick(state, hit, point) : setSelection(state, hit)),
    doubleClick: (hit) => doubleClick(state, hit),
    hover: (screenX, screenY, inside) => {
      state.mouse = inside ? { x: screenX, y: screenY } : null;
      if (!inside) setHover(state, null);
    },
    interact: () => takeCamera(state, loop),
    overview: () => overview(state, true),
    zoomStep: (steps, screenX, screenY) => zoomStep(state, steps, screenX, screenY),
    active: () => !state.loop.suspended,
    keys: () => !state.visitMode,
  });
  // Dragging, pinching and hovering do not go through interact() on every move: the loop stays at 60 fps while there is input.
  const onActivity = () => markInput(state, loop);
  state.canvas.addEventListener('pointermove', onActivity, { signal: state.abort.signal, passive: true });
  state.canvas.addEventListener('pointerdown', onActivity, { signal: state.abort.signal, passive: true });
  return detach;
}

/** The room a hit belongs to: the room itself, the room an agent is in, or the room under the point when nothing was hit. */
function roomOfHit(state: WorldState, hit: Hit, world: { x: number; y: number }): string | null {
  if (hit?.type === 'room') return hit.id;
  if (hit?.type === 'agent') return state.sim.chars.get(hit.id)?.roomId ?? null;
  return roomAtWorld(state, world);
}

/** Right click on a room (or on an agent inside it): the UI offers to rename the room. */
function onContextMenu(state: WorldState, event: MouseEvent): void {
  if (!state.listeners.roomMenu.size) return;
  const bounds = state.canvas.getBoundingClientRect();
  const screenX = event.clientX - bounds.left;
  const screenY = event.clientY - bounds.top;
  const roomId = roomOfHit(state, pick(state, screenX, screenY), state.camera.screenToWorld(screenX, screenY));
  if (!roomId || !state.sim.rooms.has(roomId)) return;
  event.preventDefault();
  state.listeners.roomMenu.forEach((callback) => callback(roomId, { x: event.clientX, y: event.clientY }));
}

/** Context menu, window resize and tab visibility. Returns the function that removes the listeners. */
export function attachWorldEvents(state: WorldState, loop: WorldLoop): () => void {
  const onResize = () => resize(state);
  const onMenu = (event: MouseEvent) => onContextMenu(state, event);
  const onVisibility = () => loop.onVisibility();
  state.canvas.addEventListener('contextmenu', onMenu);
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('resize', onResize);
    state.canvas.removeEventListener('contextmenu', onMenu);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
