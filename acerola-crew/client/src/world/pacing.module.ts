// Office loop pacing: 60 fps only when the camera moves or there is input; 30 (15 unfocused) when something moves
// on screen; with no motion or with power saving, 10 (5 unfocused).
// Pure (no DOM): tested in pacing.module.test.ts.

/** Something moving on screen (character, room assembly, particles), window focused. */
export const IDLE_FPS = 30;
/** Something moving on screen, window not focused (e.g. on a second monitor). */
export const UNFOCUSED_FPS = 15;
/** Nothing moving on screen, or power saving; window focused (typing swaps pose every 120 ms). */
export const STILL_FPS = 10;
/** Nothing moving on screen, or power saving; window not focused. */
export const STILL_UNFOCUSED_FPS = 5;
/** How long after an input (mouse, wheel, touch, keyboard) the loop keeps the monitor's pace. */
export const ACTIVE_GRACE_MS = 1000;

/** Inputs that decide the frame cap. */
export interface FrameCapState {
  /** Cap requested by the UI (`setFrameCap`, e.g. 30 with the terminal open); 0 = none. */
  uiCap: number;
  /** Camera moving, recent input or timelapse. */
  active: boolean;
  /** Window has focus. */
  focused: boolean;
  /** "Power saving" preference. */
  powerSave: boolean;
  /** The last frame drew something moving (walking/running character, room assembly, particles, ping-pong). */
  motion: boolean;
}

/** Frame rate for a window state that is not active, given whether motion is still on screen. */
function relaxedFps(state: FrameCapState): number {
  const still = state.powerSave || !state.motion;
  if (still) return state.focused ? STILL_FPS : STILL_UNFOCUSED_FPS;
  return state.focused ? IDLE_FPS : UNFOCUSED_FPS;
}

/** Frames-per-second limit (0 = the monitor's own). */
export function frameCapFor(state: FrameCapState): number {
  if (state.active) return state.uiCap;
  const idle = relaxedFps(state);
  return state.uiCap > 0 ? Math.min(state.uiCap, idle) : idle;
}

/**
 * Below 30 fps the loop sleeps in a setTimeout instead of skipping requestAnimationFrame frames: rAF wakes the
 * page 60 times per second even without drawing (measured: ~8% CPU at 1 fps).
 */
export function sleepsBetweenFrames(cap: number): boolean {
  return cap > 0 && cap < IDLE_FPS;
}
