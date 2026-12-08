// The visit scene's part of the world: the visitor, their keyboard, the building lights and the exit through the elevator.
import { TILE } from '../art/api.type';
import type { AgentInfo } from '../../../shared/types.type';
import { RECEPTION_ID } from './layout/core.module';
import type { Hit, ScreenPoint } from './input.type';
import type { VisitLight } from './sim/sim.module';
import { NO_INTENT, VISITOR_ID, visitorInfo, type VisitorIntent } from './sim/visitor.module';
import { setSelection } from './world-selection.module';
import type { WorldState } from './world-state.type';
import { headScreenPoint } from './world-view.module';

/** What the visit scene uses of its world (createWorld with `visit: true`). */
export interface VisitWorld {
  /** My character enters through the elevator (null removes it). */
  setVisitor(visitor: { name: string; look: 'f' | 'm'; parts?: AgentInfo['parts'] } | null): void;
  /** The keyboard: where the visitor walks. */
  setIntent(intent: VisitorIntent): void;
  /** Building lights (off, discreet, live). */
  setLight(mode: VisitLight): void;
  /** Near an elevator, free to leave? */
  atExit(): boolean;
  /** Walks to the nearest elevator, gets in and disappears; `done` when the door closes. */
  exit(done: () => void): boolean;
  /** Visitor position on screen (CSS px), for the "Leave (E)" hint; null off screen or without a visitor. */
  visitorScreen(): ScreenPoint | null;
  /** The reception wall board on screen (CSS px): the place of the gate's stamp board; null off screen. */
  boardScreen(): { x: number; y: number; w: number; h: number } | null;
}

/** Makes the camera follow the visitor (when there is one). */
export function followVisitor(state: WorldState): void {
  if (!state.sim.visitor) return;
  state.framing.userMoved = true;
  state.camera.follow = VISITOR_ID;
}

/** Visit: a tap on the floor walks the visitor there (on an agent, it opens their card). */
export function visitClick(state: WorldState, hit: Hit, point: ScreenPoint): void {
  if (hit?.type === 'agent') {
    setSelection(state, hit);
    return;
  }
  setSelection(state, null);
  const world = state.camera.screenToWorld(point.x, point.y);
  if (state.sim.visitorWalkTo(Math.floor(world.x / TILE), Math.floor(world.y / TILE))) followVisitor(state);
}

/** The reception board's rectangle on screen, or null when it is not in view. */
function boardOnScreen(state: WorldState): { x: number; y: number; w: number; h: number } | null {
  const rect = state.visitMode ? state.renderer.paintingRect(RECEPTION_ID) : null;
  if (!rect) return null;
  const { camera } = state;
  const topLeft = camera.worldToScreen(rect.x, rect.y);
  const bottomRight = camera.worldToScreen(rect.x + rect.w, rect.y + rect.h);
  if (bottomRight.x < 0 || bottomRight.y < 0 || topLeft.x > camera.viewW || topLeft.y > camera.viewH) return null;
  return { x: topLeft.x, y: topLeft.y, w: bottomRight.x - topLeft.x, h: bottomRight.y - topLeft.y };
}

/** The visit scene's API over a world. Outside visit mode every call does nothing. */
export function createVisitApi(state: WorldState): VisitWorld {
  return {
    setVisitor: (visitor) => {
      if (!state.visitMode) return;
      state.sim.setVisitor(visitor ? visitorInfo(visitor, Date.now()) : null, Date.now());
    },
    setIntent: (intent) => {
      state.sim.visitorIntent = state.visitMode ? { ...intent } : { ...NO_INTENT };
    },
    setLight: (mode) => {
      if (!state.visitMode || state.sim.visitLight === mode) return;
      state.sim.visitLight = mode;
      state.sim.applyVisitLight(Date.now());
    },
    atExit: () => state.visitMode && !!state.sim.visitorElevator(),
    exit: (done) => {
      if (!state.visitMode || !state.sim.visitorExit(done)) return false;
      followVisitor(state);
      return true;
    },
    visitorScreen: () => headScreenPoint(state, VISITOR_ID),
    boardScreen: () => boardOnScreen(state),
  };
}
