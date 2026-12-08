// Selection, hover and hit-testing: what is under the pointer, what the user picked and who has to be told.
import { TILE } from '../art/api.type';
import type { Selection } from './api.module';
import { inRect } from './layout/geometry.util';
import type { Hit } from './input.type';
import { VISITOR_ID } from './sim/visitor.module';
import { focusAgent, focusRoom } from './world-focus.module';
import type { WorldState } from './world-state.type';

/** Slack, in screen px, added around a character's head box when picking it (it grows at low zoom, never below 1 world px). */
const PICK_SLACK_SCREEN_PX = 3;

/** Whether two selections point at the same thing. */
export function sameSelection(first: Selection, second: Selection): boolean {
  return first === second || (!!first && !!second && first.type === second.type && first.id === second.id);
}

/** The agent whose head box holds a world point (the one drawn in front when they overlap), or null. */
function agentAt(state: WorldState, world: { x: number; y: number }): string | null {
  let best: string | null = null;
  let bestDepth = -Infinity;
  const slack = Math.max(1, PICK_SLACK_SCREEN_PX / state.camera.zoom);
  for (const [id, head] of state.renderer.heads) {
    if (!head.visible || id === VISITOR_ID) continue;
    const inside =
      world.x >= head.bx - slack &&
      world.x <= head.bx + head.bw + slack &&
      world.y >= head.by - slack &&
      world.y <= head.by + head.bh + slack;
    if (inside && head.depth > bestDepth) {
      bestDepth = head.depth;
      best = id;
    }
  }
  return best;
}

/** The id of the room (present and not a ghost) at a world point, or null. */
export function roomAtWorld(state: WorldState, world: { x: number; y: number }): string | null {
  const tileX = Math.floor(world.x / TILE);
  const tileY = Math.floor(world.y / TILE);
  for (const room of state.sim.rooms.values()) if (room.present && !room.ghost && inRect(room.layout.rect, tileX, tileY)) return room.id;
  return null;
}

/** What lies under a screen point: an agent first, then a room, else nothing. */
export function pick(state: WorldState, screenX: number, screenY: number): Hit {
  const world = state.camera.screenToWorld(screenX, screenY);
  const agent = agentAt(state, world);
  if (agent) return { type: 'agent', id: agent };
  const room = roomAtWorld(state, world);
  return room ? { type: 'room', id: room } : null;
}

/** Tells the UI that the selection changed. */
function emitSelect(state: WorldState): void {
  state.listeners.select.forEach((callback) => callback(state.selection));
}

/** Selects (or clears) an agent or room, optionally flying the camera to it. Notifies the UI when the selection changed. */
export function setSelection(state: WorldState, selection: Selection, focus = false): void {
  const same = sameSelection(selection, state.selection);
  state.selection = selection;
  // With "follow selected" on, the camera tracks the chosen agent (or stops following).
  if (state.options.followSelected) state.camera.follow = selection?.type === 'agent' ? selection.id : null;
  if (focus && selection) {
    if (selection.type === 'agent') focusAgent(state, selection.id, { follow: state.options.followSelected });
    else focusRoom(state, selection.id);
  }
  if (!same) emitSelect(state);
}

/** Sets the hovered agent (null = none): the cursor changes and the UI is told. */
export function setHover(state: WorldState, id: string | null): void {
  if (id === state.hover) return;
  state.hover = id;
  state.canvas.style.cursor = id ? 'pointer' : 'grab';
  state.listeners.hover.forEach((callback) => callback(id));
}

/** Drops the selection when whoever (or whatever room) it pointed at is gone. */
export function dropGoneSelection(state: WorldState): void {
  const { selection } = state;
  if (selection?.type === 'agent' && !state.sim.chars.has(selection.id)) setSelection(state, null);
  if (state.selection?.type === 'room' && !state.sim.rooms.has(state.selection.id)) setSelection(state, null);
}
