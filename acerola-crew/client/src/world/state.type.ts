// The mutable state of one office world. The world modules (view, focus, selection, data, loop...) are functions over this state,
// so no module owns it and none needs to import another just to reach a variable.
import type { OfficeStore } from '../net/store/store.component';
import type { Selection, SocialEvent, SoundCue, WorldOptions, WorldPlayback } from './api.module';
import type { WorldAssets } from './assets.util';
import type { Camera } from './camera/camera.module';
import type { WorldDebug } from './debug/debug.util';
import type { ScreenPoint } from './input/input.type';
import type { Overlay } from './render/overlay/overlay.component';
import type { Renderer } from './render/renderer.component';
import type { Sim } from './sim/sim.module';
import type { SoundCues } from './sound-cues.module';

/** The listeners the UI registered with the world. */
export interface WorldListeners {
  select: Set<(selection: Selection) => void>;
  hover: Set<(id: string | null) => void>;
  social: Set<(event: SocialEvent) => void>;
  sound: Set<(cue: SoundCue) => void>;
  roomMenu: Set<(roomId: string, at: ScreenPoint) => void>;
}

/** The parts that are rebuilt together when the timelapse starts, jumps or ends. */
export interface SimulationParts {
  sim: Sim;
  renderer: Renderer;
  overlay: Overlay;
  cues: SoundCues;
  debug: WorldDebug;
}

/** Bookkeeping of the draw loop: the scheduled frame, the pacing and the suspension of the office. */
export interface LoopState {
  /** The animation frame request in flight. */
  raf: number;
  /** Next frame scheduled on a timer (pace below 30 fps); 0 = none. */
  timer: ReturnType<typeof setTimeout> | 0;
  /** Timestamp of the last frame that was drawn. */
  lastTs: number;
  /** When the tab was hidden (0 = visible). */
  hiddenAt: number;
  /** Office off screen (the city is open): no draw loop and no camera keyboard. */
  suspended: boolean;
  suspendedAt: number;
  /** Limit asked by the UI (0 = none); the loop still applies the still-office pacing (pacing.module.ts). */
  frameCap: number;
  /** Last user input in the office (performance.now()): the loop keeps 60 fps for ACTIVE_GRACE_MS after it. */
  lastInputAt: number;
  /** The camera moved in the last drawn frame (animation, follow, drag, pinch). */
  cameraMoved: boolean;
}

/** Whether the camera has been framed, and whether the user has taken it over. */
export interface Framing {
  userMoved: boolean;
  framed: boolean;
  /** Building columns at the last frame (a change reframes the camera). */
  lastCols: number;
}

/** Everything the world modules share. */
export interface WorldState extends SimulationParts {
  readonly canvas: HTMLCanvasElement;
  readonly store: OfficeStore;
  /** The visit scene: a `Sim` that does not depend on status time, with a visitor walking by keyboard and click. */
  readonly visitMode: boolean;
  readonly camera: Camera;
  readonly abort: AbortController;
  readonly listeners: WorldListeners;
  /** The screen canvas context: always at the real density (sharp text). */
  readonly view: CanvasRenderingContext2D;
  options: WorldOptions;
  /** Power saving: the world is drawn on this canvas at 1x and scaled up onto the screen one (null outside power saving). */
  scene: HTMLCanvasElement | null;
  /** Density of the screen canvas (the real one, 1 to 3). */
  viewDpr: number;
  assets: WorldAssets | null;
  /** Timelapse on: the world has its own clock (`worldNow`), sped up by the animation factor. */
  playback: WorldPlayback | null;
  /** Building opened by the project city (project root); null = the office with everyone. */
  project: string | null;
  worldNow: number;
  selection: Selection;
  hover: string | null;
  mouse: ScreenPoint | null;
  loop: LoopState;
  framing: Framing;
}
