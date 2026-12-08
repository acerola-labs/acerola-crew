// What the UI can ask of the world besides moving the camera: options, view insets, timelapse, project, suspension and frame cap.
import type { ViewInsets, WorldOptions, WorldPlayback } from './api.module';
import { applyStoreSnapshot } from './world-data.module';
import type { WorldLoop } from './world-loop.module';
import { zoomCameraAt, overview, resize, updateBounds } from './world-view.module';
import { rebuildSimulation } from './world-simulation.module';
import type { WorldState } from './world-state.type';

/** A new insets value when it is a finite number (never negative); otherwise the current one. */
function insetOr(value: number | undefined, current: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : current;
}

/** Applies a partial change of options: the follow mode and, when power saving flipped, a new density and a fresh zoom level. */
export function setOptions(state: WorldState, loop: WorldLoop, patch: Partial<WorldOptions>): void {
  const { camera } = state;
  const wasPowerSave = !!state.options.powerSave;
  state.options = { ...state.options, ...patch };
  const { selection } = state;
  if (patch.followSelected !== undefined) camera.follow = patch.followSelected && selection?.type === 'agent' ? selection.id : null;
  // New density: the current zoom may no longer be a sharp level.
  if (!!state.options.powerSave !== wasPowerSave && state.framing.framed) {
    resize(state);
    if (state.framing.userMoved) zoomCameraAt(camera, camera.snapZoom(camera.zoom), { x: camera.viewW / 2, y: camera.viewH / 2 });
    else overview(state, true);
  }
  loop.wake();
}

/** Sets the screen margins covered by the UI; the camera is reframed when the user has not taken it over. */
export function setViewInsets(state: WorldState, insets: Partial<ViewInsets>): void {
  const { camera, framing } = state;
  const current = camera.insets;
  camera.insets = {
    top: insetOr(insets.top, current.top),
    right: insetOr(insets.right, current.right),
    bottom: insetOr(insets.bottom, current.bottom),
    left: insetOr(insets.left, current.left),
  };
  updateBounds(state);
  if (!framing.userMoved && framing.framed) overview(state, true);
}

/** Starts (or ends, with null) the timelapse: the world restarts from scratch on the replay clock. */
export function setPlayback(state: WorldState, playback: WorldPlayback | null): void {
  state.playback = playback;
  state.worldNow = playback ? playback.clock() : 0;
  rebuildSimulation(state);
}

/** Opens a project's building (null = the office with everyone). Restarts the world, as in the timelapse. */
export function setProject(state: WorldState, root: string | null): void {
  if (root === state.project) return;
  state.project = root;
  // Starts over: whoever belongs to the building already shows in place, with no exit parade.
  rebuildSimulation(state);
  applyStoreSnapshot(state);
  overview(state, false);
}

/** Suspends the office (the city is open) or brings it back. */
export function setSuspended(state: WorldState, loop: WorldLoop, suspended: boolean): void {
  if (suspended === state.loop.suspended) return;
  state.loop.suspended = suspended;
  if (suspended) loop.suspend();
  else loop.resume();
}

/** Caps the frame rate (0 = no cap). */
export function setFrameCap(state: WorldState, loop: WorldLoop, fps: number): void {
  const next = Math.max(0, fps);
  if (next === state.loop.frameCap) return;
  state.loop.frameCap = next;
  loop.wake();
}

/** Forgets the listeners the UI registered for selection, hover, social events and sounds (used when the world is destroyed). */
export function clearListeners(state: WorldState): void {
  const { select, hover, social, sound } = state.listeners;
  [select, hover, social, sound].forEach((listeners) => listeners.clear());
}
