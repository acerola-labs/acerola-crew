// The office world: wires the simulation (sim/), the drawing (render/), the camera and the input together and implements the
// WorldApi contract the UI consumes. The pieces live in the world-*.module.ts files; this one only assembles them.
import type { OfficeStore } from '../net/store.component';
import type { WorldApi } from './api.module';
import type { WorldDebug } from './debug.util';
import { clearListeners, setFrameCap, setOptions, setPlayback, setProject, setSuspended, setViewInsets } from './world-controls.module';
import { connectWorldData } from './world-data.module';
import { focusAgent, focusRoom, zoomBy } from './world-focus.module';
import { attachWorldEvents, attachWorldInput } from './world-input.module';
import { WorldLoop } from './world-loop.module';
import { setSelection } from './world-selection.module';
import { createWorldState } from './world-simulation.module';
import type { WorldState } from './world-state.type';
import { createVisitApi, type VisitWorld } from './world-visit.module';
import { headScreenPoint, overview, resize } from './world-view.module';

export * from './api.module';
export type { WorldDebug } from './debug.util';
export type { VisitWorld } from './world-visit.module';

/** Options of `createWorld`. */
export interface CreateWorldOptions {
  /**
   * Visit to a building of the world (visit scene): `Sim` with nothing that depends on the status time (SimMode.visit), the visitor
   * walking by keyboard and click (the camera follows them) and the wallets of the social life under the `world:` key.
   */
  visit?: boolean;
}

/** The world the UI gets: the WorldApi contract plus the debug tools and the visit scene's part. */
export type World = WorldApi & { debug: WorldDebug; visit: VisitWorld };

/** Adds a listener to a set and returns the function that removes it. */
function subscribe<Listener>(listeners: Set<Listener>, listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The part of the API about selection and camera moves. */
function selectionAndCameraApi(
  state: WorldState,
): Pick<WorldApi, 'select' | 'getSelection' | 'focusAgent' | 'focusRoom' | 'overview' | 'zoomBy'> {
  return {
    select: (selection, options) => setSelection(state, selection, !!options?.focus),
    getSelection: () => state.selection,
    focusAgent: (id, options) => focusAgent(state, id, options),
    focusRoom: (id) => focusRoom(state, id),
    overview: () => {
      state.framing.userMoved = false;
      overview(state, true);
    },
    zoomBy: (factor) => zoomBy(state, factor),
  };
}

/** The part of the API about the listeners the UI registers. */
function subscriptionsApi(state: WorldState): Pick<WorldApi, 'onSelect' | 'onHover' | 'onRoomContextMenu' | 'onSocialEvent' | 'onSound'> {
  const { listeners } = state;
  return {
    onSelect: (callback) => subscribe(listeners.select, callback),
    onHover: (callback) => subscribe(listeners.hover, callback),
    onRoomContextMenu: (callback) => subscribe(listeners.roomMenu, callback),
    onSocialEvent: (callback) => subscribe(listeners.social, callback),
    onSound: (callback) => subscribe(listeners.sound, callback),
  };
}

/** The part of the API about options, the view, the timelapse, the project and the loop. */
function controlsApi(
  state: WorldState,
  loop: WorldLoop,
): Pick<
  WorldApi,
  | 'getOptions'
  | 'setOptions'
  | 'setViewInsets'
  | 'screenPositionOf'
  | 'social'
  | 'setDismissed'
  | 'setPlayback'
  | 'getProject'
  | 'setProject'
  | 'setSuspended'
  | 'setFrameCap'
> {
  return {
    getOptions: () => ({ ...state.options }),
    setOptions: (options) => setOptions(state, loop, options),
    setViewInsets: (insets) => setViewInsets(state, insets),
    screenPositionOf: (id) => headScreenPoint(state, id),
    social: (id) => state.sim.social.info(id),
    setDismissed: (ids) => state.sim.setDismissed(ids),
    setPlayback: (playback) => setPlayback(state, playback),
    getProject: () => state.project,
    setProject: (root) => setProject(state, root),
    setSuspended: (suspended) => setSuspended(state, loop, suspended),
    setFrameCap: (fps) => setFrameCap(state, loop, fps),
  };
}

/** Creates the office world over a canvas, fed by the store, and starts drawing it. */
export function createWorld(canvas: HTMLCanvasElement, store: OfficeStore, options: CreateWorldOptions = {}): World {
  const state = createWorldState(canvas, store, !!options.visit);
  const loop = new WorldLoop(state);
  const detachInput = attachWorldInput(state, loop);
  const stopData = connectWorldData(state);
  const detachEvents = attachWorldEvents(state, loop);
  resize(state);
  loop.start();

  const destroy = () => {
    loop.stop();
    state.abort.abort();
    stopData();
    detachInput();
    detachEvents();
    clearListeners(state);
  };
  return {
    ...selectionAndCameraApi(state),
    ...subscriptionsApi(state),
    ...controlsApi(state, loop),
    destroy,
    get debug() {
      return state.debug;
    },
    visit: createVisitApi(state),
  };
}
