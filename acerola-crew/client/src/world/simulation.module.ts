// Life cycle of the simulation + renderer + overlay of a world: created with the world and recreated by the timelapse and the city.
import * as artModule from '../art/art.module';
import type { ArtModule } from '../art/api.type';
import type { OfficeStore } from '../net/store/store.component';
import { DEFAULT_WORLD_OPTIONS, type WorldOptions } from './api.module';
import { Camera } from './camera/camera.module';
import { createDebug } from './debug/debug.util';
import { Overlay } from './render/overlay/overlay.component';
import { Renderer } from './render/renderer.component';
import { Sim } from './sim/sim.module';
import { SoundCues } from './sound-cues.module';
import { setHover } from './selection.module';
import type { Framing, LoopState, SimulationParts, WorldListeners, WorldState } from './state.type';

const art: ArtModule = artModule;

/** What it takes to create the simulation parts. */
interface PartsEnv {
  /** Canvas the renderer draws the world on. */
  target: HTMLCanvasElement;
  /** Screen canvas context for the overlay; null = the one of the new renderer (the first time). */
  view: CanvasRenderingContext2D | null;
  getOptions: () => WorldOptions;
  visitMode: boolean;
  camera: Camera;
  /** Wallet storage: `undefined` = the browser's, `null` = memory only (timelapse). */
  storage: null | undefined;
  onCameraMoved: () => void;
}

/** Creates a simulation with its renderer, overlay, sound cues and debug tools; also returns the screen context in use. */
export function createSimulationParts(env: PartsEnv): SimulationParts & { view: CanvasRenderingContext2D } {
  const sim = new Sim(art, env.getOptions, env.storage, { visit: env.visitMode });
  const renderer = new Renderer(env.target, art, sim, env.camera);
  const view = env.view ?? renderer.ctx;
  const overlay = new Overlay(view, sim, renderer, env.camera);
  const debug = createDebug(sim, renderer, env.camera, env.onCameraMoved);
  return { sim, renderer, overlay, cues: new SoundCues(sim, env.camera), debug, view };
}

/** The loop bookkeeping of a world that has not drawn anything yet. */
function initialLoopState(): LoopState {
  return { raf: 0, timer: 0, lastTs: 0, hiddenAt: 0, suspended: false, suspendedAt: 0, frameCap: 0, lastInputAt: 0, cameraMoved: false };
}

/** The listeners of a world that nobody has subscribed to yet. */
function emptyListeners(): WorldListeners {
  return { select: new Set(), hover: new Set(), social: new Set(), sound: new Set(), roomMenu: new Set() };
}

/** The state of a new world over `canvas`: camera, simulation and everything else at its starting value. */
export function createWorldState(canvas: HTMLCanvasElement, store: OfficeStore, visitMode: boolean): WorldState {
  const camera = new Camera();
  const framing: Framing = { userMoved: false, framed: false, lastCols: -1 };
  const state: { options: WorldOptions } = { options: { ...DEFAULT_WORLD_OPTIONS } };
  const parts = createSimulationParts({
    target: canvas,
    view: null,
    getOptions: () => state.options,
    visitMode,
    camera,
    storage: undefined,
    onCameraMoved: () => {
      framing.userMoved = true;
    },
  });
  const { view, ...simulation } = parts;
  return Object.assign(state, simulation, {
    canvas,
    store,
    visitMode,
    camera,
    abort: new AbortController(),
    listeners: emptyListeners(),
    view,
    scene: null,
    viewDpr: 1,
    assets: null,
    playback: null,
    project: null,
    worldNow: 0,
    selection: null,
    hover: null,
    mouse: null,
    loop: initialLoopState(),
    framing,
  });
}

/**
 * Restarts simulation and drawing from scratch (the next snapshot is the initial load: everyone already in place). In the timelapse
 * the wallets stay in memory only, without touching the coins kept in the browser.
 */
export function rebuildSimulation(state: WorldState): void {
  // Live wallets save every 5 s: keep what changed since the last time (in the replay, nothing is saved).
  state.sim.social.wallets.save(Date.now());
  const parts = createSimulationParts({
    target: state.scene ?? state.canvas,
    view: state.view,
    getOptions: () => state.options,
    visitMode: state.visitMode,
    camera: state.camera,
    storage: state.playback ? null : undefined,
    onCameraMoved: () => {
      state.framing.userMoved = true;
    },
  });
  const { view: _view, ...simulation } = parts;
  Object.assign(state, simulation);
  if (state.assets) state.renderer.setAssets(state.assets);
  const playback = state.playback;
  if (playback) state.renderer.clock = () => playback.clock();
  state.framing.lastCols = -1;
  setHover(state, null);
}
