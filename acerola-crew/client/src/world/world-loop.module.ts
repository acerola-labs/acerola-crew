// The world's draw loop: schedules frames at the pace the situation calls for, advances the simulation and the camera, and draws.
import { renderDpr } from './camera.module';
import { seasonalThemeFor } from './api.module';
import { ACTIVE_GRACE_MS, frameCapFor, sleepsBetweenFrames } from './pacing.module';
import { VISITOR_ID } from './sim/visitor.module';
import { AGENT_CENTER_OFFSET } from './world-focus.module';
import { dropGoneSelection, pick, setHover } from './world-selection.module';
import type { WorldState } from './world-state.type';
import { followVisitor } from './world-visit.module';
import { overview, resize, updateBounds } from './world-view.module';

/** Milliseconds in a second. */
const MS_PER_SECOND = 1000;
/** The monitor's nominal refresh rate, used to time the frames of a sleeping loop. */
const MONITOR_FPS = 60;
/** Slack, in ms: at 30 fps on a 60 Hz monitor the 33.3 ms frame must not slip to the next one. */
const FRAME_SKIP_SLACK_MS = 2;
/** Longest step the loop simulates, in seconds: at 5 fps (power saving, unfocused) a frame lasts 0.2 s and must not slow the simulation. */
const MAX_FRAME_SECONDS = 0.25;
/** How long away (hidden tab, suspended office), in ms, before the simulation catches up on what it missed. */
const LONG_ABSENCE_MS = 5000;
/** Camera position change, in px, below which the camera counts as still. */
const CAMERA_MOVE_EPSILON = 0.01;
/** Camera zoom change below which the camera counts as still. */
const ZOOM_MOVE_EPSILON = 1e-4;

/** The time of one frame: the wall clock, the real step, the simulated step and the simulated time. */
interface FrameClock {
  real: number;
  realDt: number;
  dt: number;
  now: number;
}

/** The selection and hover that the renderer and the overlay highlight. */
function highlightOf(state: WorldState): { agent: string | null; room: string | null; hover: string | null } {
  const { selection } = state;
  return {
    agent: selection?.type === 'agent' ? selection.id : null,
    room: selection?.type === 'room' ? selection.id : null,
    hover: state.hover,
  };
}

/** Frames-per-second limit for the next frame (0 = the monitor's own). */
function currentFrameCap(state: WorldState): number {
  const { loop, camera, playback } = state;
  return frameCapFor({
    uiCap: loop.frameCap,
    active: loop.cameraMoved || camera.animating || !!playback || performance.now() - loop.lastInputAt < ACTIVE_GRACE_MS,
    focused: document.hasFocus(),
    powerSave: !!state.options.powerSave,
    motion: state.renderer.motion,
  });
}

/** Moves the clocks forward for this frame. In the timelapse the simulation runs on the world clock; the camera stays on real time. */
function advanceClock(state: WorldState, timestamp: number): FrameClock {
  const { loop, playback } = state;
  const real = Date.now();
  const realDt = loop.lastTs ? Math.min(MAX_FRAME_SECONDS, Math.max(0, (timestamp - loop.lastTs) / MS_PER_SECOND)) : 1 / MONITOR_FPS;
  loop.lastTs = timestamp;
  const simulatedStep = realDt * (playback ? Math.max(0, playback.scale()) : 1);
  if (playback) state.worldNow += simulatedStep * MS_PER_SECOND;
  return { real, realDt, dt: simulatedStep, now: playback ? state.worldNow : real };
}

/** Resizes when the element or the density no longer match what the camera knows. */
function resizeIfNeeded(state: WorldState): void {
  const { canvas, camera } = state;
  const dpr = renderDpr(window.devicePixelRatio, !!state.options.powerSave, camera.zoom);
  const deviceDpr = renderDpr(window.devicePixelRatio, false);
  if (canvas.clientWidth !== camera.viewW || canvas.clientHeight !== camera.viewH || dpr !== camera.dpr || deviceDpr !== state.viewDpr)
    resize(state);
}

/** Hands the matches and bets that were settled to the feed (the timelapse ones are a re-enactment of the past: left out). */
function publishSocialEvents(state: WorldState): void {
  const { events } = state.sim.social;
  if (!events.length) return;
  if (!state.playback) for (const event of events) for (const callback of state.listeners.social) callback(event);
  events.length = 0;
}

/** When the building grew or shrank, refits the camera limits and frames the building (unless the user has taken the camera over). */
function reframeOnBuildingChange(state: WorldState): void {
  const { sim, framing } = state;
  if (sim.building.cols === framing.lastCols) return;
  framing.lastCols = sim.building.cols;
  updateBounds(state);
  if (!framing.framed && sim.initialized) {
    overview(state, false);
    framing.framed = true;
  } else if (!framing.userMoved) overview(state, true);
}

/** Moves the camera one step (following whoever it follows) and records whether it moved. */
function stepCamera(state: WorldState, clock: FrameClock): void {
  const { camera, loop } = state;
  const followed = camera.follow ? state.sim.person(camera.follow) : undefined;
  if (camera.follow && !followed) camera.follow = null;
  const before = { x: camera.x, y: camera.y, zoom: camera.zoom };
  camera.update(clock.real, followed ? camera.centerFor(followed.x, followed.y - AGENT_CENTER_OFFSET, camera.zoom) : null, clock.realDt);
  // Following someone walking, or the camera sliding: 30 fps there would look jerky.
  loop.cameraMoved =
    Math.abs(camera.x - before.x) + Math.abs(camera.y - before.y) > CAMERA_MOVE_EPSILON ||
    Math.abs(camera.zoom - before.zoom) > ZOOM_MOVE_EPSILON;
}

/** Power saving: the world (1x) is scaled up without smoothing; the text comes afterwards, at the screen density. */
function presentScene(state: WorldState): void {
  const { scene, view, canvas } = state;
  if (!scene) return;
  view.setTransform(1, 0, 0, 1, 0, 0);
  view.imageSmoothingEnabled = false;
  view.drawImage(scene, 0, 0, canvas.width, canvas.height);
}

/** Visit: walking by keyboard, the camera goes along. */
function followVisitorWhenWalking(state: WorldState): void {
  const { sim, visitMode, camera } = state;
  if (visitMode && sim.visitor && (sim.visitorIntent.dx || sim.visitorIntent.dy) && camera.follow !== VISITOR_ID) followVisitor(state);
}

/** Advances the simulation one step and brings the renderer up to date with it. */
function updateWorld(state: WorldState, clock: FrameClock): void {
  state.sim.update(clock.dt, clock.now);
  publishSocialEvents(state);
  state.renderer.sync(seasonalThemeFor(state.options.theme, new Date()));
  reframeOnBuildingChange(state);
  followVisitorWhenWalking(state);
  stepCamera(state, clock);
}

/** Draws the world, then the overlay. */
function drawWorld(state: WorldState, clock: FrameClock): void {
  const highlight = highlightOf(state);
  state.renderer.frame(clock.now, clock.dt, state.options, highlight);
  presentScene(state);
  state.overlay.draw(clock.now, state.options, highlight, state.viewDpr);
  state.renderer.pruneHeads();
}

/** What happens after drawing: sounds, hover under the mouse and a selection whose target left. */
function settleAfterDraw(state: WorldState, clock: FrameClock): void {
  const { sound } = state.listeners;
  // In the timelapse the world is mute: keyboard and elevator at high speed would only make noise.
  if (sound.size && !state.playback) state.cues.update(clock.now, (cue) => sound.forEach((callback) => callback(cue)));
  if (state.mouse) {
    const hit = pick(state, state.mouse.x, state.mouse.y);
    setHover(state, hit?.type === 'agent' ? hit.id : null);
  }
  dropGoneSelection(state);
}

/** Catches the simulation up on the time spent away (when it was long enough to matter). */
function catchUpAfter(state: WorldState, since: number): void {
  if (since && Date.now() - since > LONG_ABSENCE_MS) state.sim.fastForward(state.playback ? state.worldNow : Date.now());
}

/** The frame loop of a world. */
export class WorldLoop {
  constructor(private readonly state: WorldState) {}

  /** Starts drawing frames. */
  start(): void {
    this.state.loop.raf = requestAnimationFrame(this.frame);
  }

  /** Stops the loop for good (the timer and the pending frame). */
  stop(): void {
    cancelAnimationFrame(this.state.loop.raf);
    clearTimeout(this.state.loop.timer);
  }

  /** User input while the loop sleeps on a timer: draws now, without waiting up to 200 ms. */
  wake(): void {
    const { loop } = this.state;
    if (!loop.timer || loop.suspended) return;
    clearTimeout(loop.timer);
    loop.timer = 0;
    loop.raf = requestAnimationFrame(this.frame);
  }

  /** The office left the screen (the city opened): no frames, no hover. */
  suspend(): void {
    const { loop } = this.state;
    cancelAnimationFrame(loop.raf);
    clearTimeout(loop.timer);
    loop.timer = 0;
    loop.suspendedAt = Date.now();
    setHover(this.state, null);
    this.state.mouse = null;
  }

  /** The office is back on screen: catches up on the time away and starts drawing again. */
  resume(): void {
    const { loop } = this.state;
    loop.lastTs = 0;
    catchUpAfter(this.state, loop.suspendedAt);
    loop.suspendedAt = 0;
    loop.hiddenAt = 0;
    clearTimeout(loop.timer);
    loop.timer = 0;
    loop.raf = requestAnimationFrame(this.frame);
  }

  /** The tab was hidden or shown: remembers when, and catches up after a long absence. */
  onVisibility(): void {
    const { loop } = this.state;
    if (loop.suspended) return;
    if (document.hidden) {
      loop.hiddenAt = Date.now();
      return;
    }
    loop.lastTs = 0;
    catchUpAfter(this.state, loop.hiddenAt);
    loop.hiddenAt = 0;
  }

  /** Schedules the next frame: below 30 fps it sleeps on a timer and only then asks for the animation frame (aligned to the screen). */
  private schedule(cap: number): void {
    const { loop } = this.state;
    if (!sleepsBetweenFrames(cap)) {
      loop.raf = requestAnimationFrame(this.frame);
      return;
    }
    loop.timer = setTimeout(
      () => {
        loop.timer = 0;
        loop.raf = requestAnimationFrame(this.frame);
      },
      Math.max(0, MS_PER_SECOND / cap - MS_PER_SECOND / MONITOR_FPS),
    );
  }

  /** One animation frame: pick the pace, skip the frame if it came too early, otherwise advance and draw. */
  private readonly frame = (timestamp: number): void => {
    const { state } = this;
    const cap = currentFrameCap(state);
    this.schedule(cap);
    if (cap && !sleepsBetweenFrames(cap) && state.loop.lastTs && timestamp - state.loop.lastTs < MS_PER_SECOND / cap - FRAME_SKIP_SLACK_MS)
      return;
    const clock = advanceClock(state, timestamp);
    try {
      resizeIfNeeded(state);
      updateWorld(state, clock);
      drawWorld(state, clock);
      settleAfterDraw(state, clock);
    } catch (error) {
      console.error('[world] error in the frame', error);
    }
  };
}
