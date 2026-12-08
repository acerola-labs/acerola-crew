// Camera moves the user asks for: focus an agent or a room, step or scale the zoom.
import { TILE } from '../art/api.type';
import { flyCameraTo, zoomCameraAt, ZOOM_EPSILON } from './world-view.module';
import type { WorldState } from './world-state.type';

/** Zoom used when focusing an agent (at least this level, snapped to a sharp one). */
const AGENT_FOCUS_ZOOM = 3;
/** Pixels above the agent's feet that the camera centers on (about the middle of the body). */
export const AGENT_CENTER_OFFSET = 12;
/** Margin, in px, kept around a focused room. */
const ROOM_FIT_MARGIN = 40;
/** The room rectangle is grown by this much at the top and by twice as much in height, so the wall face fits. */
const ROOM_TOP_PADDING = 8;
/** Highest zoom of a room focus. */
const MAX_ROOM_ZOOM = 4;

/** Flies the camera to an agent, optionally following it afterwards. */
export function focusAgent(state: WorldState, id: string, opts: { follow?: boolean } = {}): void {
  const { camera } = state;
  const character = state.sim.person(id);
  if (!character) return;
  state.framing.userMoved = true;
  const zoom = Math.max(camera.zoom, camera.snapZoom(AGENT_FOCUS_ZOOM));
  const center = camera.centerFor(character.x, character.y - AGENT_CENTER_OFFSET, zoom);
  flyCameraTo(camera, { x: center.x, y: center.y, zoom });
  camera.follow = opts.follow ? id : null;
}

/** Flies the camera to frame a whole room. */
export function focusRoom(state: WorldState, id: string): void {
  const { camera } = state;
  const room = state.sim.rooms.get(id);
  if (!room) return;
  state.framing.userMoved = true;
  camera.follow = null;
  const tiles = room.layout.rect;
  const rect = { x: tiles.x * TILE, y: tiles.y * TILE - ROOM_TOP_PADDING, w: tiles.w * TILE, h: tiles.h * TILE + 2 * ROOM_TOP_PADDING };
  const fit = camera.fitZoom(rect, ROOM_FIT_MARGIN);
  const zoom = Math.min(MAX_ROOM_ZOOM, Math.max(camera.minZoom, camera.snapZoom(fit, 'down')));
  const center = camera.centerFor(rect.x + rect.w / 2, rect.y + rect.h / 2, zoom);
  flyCameraTo(camera, { x: center.x, y: center.y, zoom });
}

/** Moves the zoom some levels up (positive) or down (negative) around a screen point (default: the center of the view). */
export function zoomStep(state: WorldState, steps: number, screenX = state.camera.viewW / 2, screenY = state.camera.viewH / 2): void {
  state.framing.userMoved = true;
  zoomCameraAt(state.camera, state.camera.stepZoom(steps), { x: screenX, y: screenY });
}

/** Scales the zoom by a factor, landing on a sharp level (or stepping one level when the factor is too small to change it). */
export function zoomBy(state: WorldState, factor: number): void {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
  const { camera } = state;
  const target = camera.snapZoom(camera.zoom * factor, factor > 1 ? 'up' : 'down');
  if (Math.abs(target - camera.zoom) < ZOOM_EPSILON) {
    zoomStep(state, factor > 1 ? 1 : -1);
    return;
  }
  state.framing.userMoved = true;
  zoomCameraAt(camera, target, { x: camera.viewW / 2, y: camera.viewH / 2 });
}
