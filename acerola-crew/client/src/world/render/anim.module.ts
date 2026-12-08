// Curves and parameters of the room build/dismantle animations (pure).

/** Back-ease overshoot constant. */
const BACK_OVERSHOOT = 1.70158;
/** Back-ease-out cubic coefficient. */
const BACK_OVERSHOOT_PLUS_ONE = BACK_OVERSHOOT + 1;

/** Clamps a value into [0, 1]. */
export const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Ease-out with a small overshoot past 1 before settling. */
export function easeOutBack(progress: number): number {
  return 1 + BACK_OVERSHOOT_PLUS_ONE * Math.pow(progress - 1, 3) + BACK_OVERSHOOT * Math.pow(progress - 1, 2);
}

/** Ease-in that dips below 0 before accelerating. */
export function easeInBack(progress: number): number {
  return (BACK_OVERSHOOT + 1) * progress * progress * progress - BACK_OVERSHOOT * progress * progress;
}

/** Cubic ease-out: fast start, slow finish. */
export function easeOutCubic(progress: number): number {
  return 1 - Math.pow(1 - progress, 3);
}

/** How far each piece of a room is built, and which animation is running. */
export interface BuildAnim {
  /** 0..1: how much of the floor is visible. */
  floor: number;
  /** 0..1: walls. */
  walls: number;
  /** 0..1: the name sign. */
  sign: number;
  /** Phase (used to compute each piece of furniture's scale). */
  mode: 'none' | 'build' | 'dismantle';
  /** Overall progress of the phase, 0..1. */
  p: number;
}

/** The finished room: everything fully visible, no animation running. */
export const NO_ANIM: BuildAnim = { floor: 1, walls: 1, sign: 1, mode: 'none', p: 1 };

/** Window `[start, start + length]` of the overall progress during which one piece animates. */
interface ProgressWindow {
  start: number;
  length: number;
}

/** Progress of `progress` inside a window, clamped to 0..1. */
const within = (progress: number, window: ProgressWindow): number => clamp01((progress - window.start) / window.length);

const BUILD_FLOOR: ProgressWindow = { start: 0, length: 0.4 };
const BUILD_WALLS: ProgressWindow = { start: 0.22, length: 0.3 };
const BUILD_SIGN: ProgressWindow = { start: 0.84, length: 0.16 };
const DISMANTLE_FLOOR: ProgressWindow = { start: 0.7, length: 0.3 };
const DISMANTLE_WALLS: ProgressWindow = { start: 0.47, length: 0.25 };
const DISMANTLE_SIGN: ProgressWindow = { start: 0, length: 0.15 };

/** Animation state while the room is being built. */
function buildingAnim(progress: number): BuildAnim {
  return {
    floor: within(progress, BUILD_FLOOR),
    walls: easeOutCubic(within(progress, BUILD_WALLS)),
    sign: easeOutCubic(within(progress, BUILD_SIGN)),
    mode: 'build',
    p: progress,
  };
}

/** Animation state while the room is being dismantled. */
function dismantlingAnim(progress: number): BuildAnim {
  return {
    floor: 1 - within(progress, DISMANTLE_FLOOR),
    walls: 1 - within(progress, DISMANTLE_WALLS),
    sign: 1 - within(progress, DISMANTLE_SIGN),
    mode: 'dismantle',
    p: progress,
  };
}

/** Room animation state for each room phase that animates. */
const ANIM_BY_PHASE: ReadonlyMap<string, (progress: number) => BuildAnim> = new Map([
  ['building', buildingAnim],
  ['dismantling', dismantlingAnim],
]);

/** Animation state for a room phase at overall progress (the finished room for phases that do not animate). */
export function buildAnim(phase: string, progress: number): BuildAnim {
  return ANIM_BY_PHASE.get(phase)?.(progress) ?? NO_ANIM;
}

/** Where each furniture piece starts popping in/out, per the piece's order (0..1). */
const FURNITURE_BUILD_START = 0.48;
const FURNITURE_BUILD_SPREAD = 0.36;
const FURNITURE_BUILD_LENGTH = 0.13;
const FURNITURE_DISMANTLE_SPREAD = 0.33;
const FURNITURE_DISMANTLE_LENGTH = 0.12;

/** Scale of a piece while building: it bounces in, staggered by its order. */
function buildScale(anim: BuildAnim, order: number): number {
  const step = clamp01((anim.p - (FURNITURE_BUILD_START + order * FURNITURE_BUILD_SPREAD)) / FURNITURE_BUILD_LENGTH);
  return step <= 0 ? 0 : step >= 1 ? 1 : Math.max(0, easeOutBack(step));
}

/** Scale of a piece while dismantling: the last to arrive (high order) are the first to leave. */
function dismantleScale(anim: BuildAnim, order: number): number {
  const step = clamp01((anim.p - (1 - order) * FURNITURE_DISMANTLE_SPREAD) / FURNITURE_DISMANTLE_LENGTH);
  return step <= 0 ? 1 : step >= 1 ? 0 : Math.max(0, 1 - easeInBack(step));
}

/** Scale function of a furniture piece for each animation mode. */
const SCALE_BY_MODE: Readonly<Record<BuildAnim['mode'], (anim: BuildAnim, order: number) => number>> = {
  build: buildScale,
  dismantle: dismantleScale,
  none: () => 1,
};

/** Scale of a piece of furniture during the animation (bounce staggered by its order 0..1). */
export function furnitureScale(anim: BuildAnim, order: number): number {
  return SCALE_BY_MODE[anim.mode](anim, order);
}

/** Relative delay (0..1) of the floor sweep for tile (i, j) of a w x h area. */
export function sweepDelay(i: number, j: number, w: number, h: number): number {
  return (i + j * 0.8) / (w + h * 0.8);
}
