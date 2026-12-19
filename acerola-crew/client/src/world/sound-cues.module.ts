// Ambient sounds suggested by the world: keyboard of those working in view, a "ding" when an
// elevator door opens (someone arrives or leaves) and the rallies (ping-pong paddles, arcade). It only
// observes the simulation and the camera; whether it plays (preference, volume, hidden tab) is up to the UI.
import type { SoundCue } from './api.module';
import type { Camera } from './camera/camera.module';
import type { Character } from './sim/character.module';
import type { Sim } from './sim/sim.module';
import type { Gathering } from './social/gathering/gathering.module';

/** Re-evaluates who is typing every this many ms. */
const KEYS_TICK_MS = 160;
/** Period (ms) of one trip of the ping-pong ball (same as the drawing). */
const PINGPONG_PERIOD = 1_100;
/** Margin (world px) around the view inside which a source still counts as "in view". */
const VIEW_MARGIN = 16;
/** Wider margin used for furniture-sized sources (elevators, tables, arcade). */
const FURNITURE_MARGIN = 24;
/** Elevator door opening below which the door counts as closed. */
const DOOR_CLOSED = 0.01;
/** Gain of an elevator ding that happens out of view. */
const OFFSCREEN_DING_GAIN = 0.5;
/** Maximum stereo pan magnitude. */
const MAX_PAN = 0.7;
/** Quietest gain when zoomed far out, and the zoom-to-gain slope. */
const MIN_NEAR_GAIN = 0.45;
const NEAR_GAIN_BASE = 0.25;
const NEAR_GAIN_PER_ZOOM = 0.25;
/** Keyboard burst chance: base, per typist and cap. */
const KEYS_CHANCE_BASE = 0.3;
const KEYS_CHANCE_PER_TYPIST = 0.12;
const KEYS_CHANCE_MAX = 0.8;
/** Keyboard burst spacing (ms): minimum plus random span, divided by sqrt of typists (capped). */
const KEYS_GAP_MIN_MS = 700;
const KEYS_GAP_SPAN_MS = 1500;
const KEYS_TYPIST_CAP = 6;
/** Keyboard burst gain: base plus per typist, capped at 1. */
const KEYS_GAIN_BASE = 0.6;
const KEYS_GAIN_PER_TYPIST = 0.1;
/** Keystrokes per burst: minimum plus random span. */
const KEYS_COUNT_MIN = 2;
const KEYS_COUNT_SPAN = 5;
/** Arcade beep spacing (ms): minimum plus random span; and its gain factor. */
const ARCADE_GAP_MIN_MS = 500;
const ARCADE_GAP_SPAN_MS = 900;
const ARCADE_GAIN = 0.8;
/** Alpha above which a character counts as visible enough to be heard typing. */
const TYPING_MIN_ALPHA = 0.5;

/** Visible rectangle of the world, in world px. */
interface ViewRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Stereo pan and distance-based gain of a source. */
interface Loudness {
  pan: number;
  near: number;
}

/** Function that receives each sound cue. */
type Emit = (cue: SoundCue) => void;

/** Stereo pan (-0.7..0.7) of a world x inside the view. */
function panOf(x: number, view: ViewRect): number {
  const half = Math.max(1, (view.x1 - view.x0) / 2);
  return Math.max(-MAX_PAN, Math.min(MAX_PAN, ((x - (view.x0 + view.x1) / 2) / half) * MAX_PAN));
}

/** Is the point inside the view, expanded by `margin`? */
function inView(x: number, y: number, view: ViewRect, margin = VIEW_MARGIN): boolean {
  return x > view.x0 - margin && x < view.x1 + margin && y > view.y0 - margin && y < view.y1 + margin;
}

/** Seated at their own desk, typing. */
function typing(character: Character): boolean {
  return (
    character.mode === 'work' &&
    character.seated &&
    character.pose === 'type' &&
    !character.leaving &&
    !character.inside &&
    character.alpha > TYPING_MIN_ALPHA
  );
}

/** Suggests ambient sounds (elevator dings, keyboards, ping-pong, arcade) from the simulation. */
export class SoundCues {
  private doors: number[] = [];
  private keysAt = 0;
  private nextKeysAt = 0;
  private nextArcadeAt = 0;
  private rally = new Map<number, number>();

  constructor(
    private readonly sim: Sim,
    private readonly camera: Camera,
    private readonly rng: () => number = Math.random,
  ) {}

  /** Evaluates the world at `now` and emits the cues that should play. */
  update(now: number, emit: Emit): void {
    const corner = this.camera.screenToWorld(0, 0);
    const opposite = this.camera.screenToWorld(this.camera.viewW, this.camera.viewH);
    const view = { x0: corner.x, y0: corner.y, x1: opposite.x, y1: opposite.y };
    // from afar (low zoom) everything is quieter
    const near = Math.max(MIN_NEAR_GAIN, Math.min(1, NEAR_GAIN_BASE + this.camera.zoom * NEAR_GAIN_PER_ZOOM));
    this.elevators(view, emit);
    this.keys(now, view, near, emit);
    this.social(now, view, near, emit);
  }

  /** "Ding" when a door starts opening; off screen, quieter (still tells that someone arrived). */
  private elevators(view: ViewRect, emit: Emit): void {
    this.sim.elevators.forEach((elevator, index) => {
      const previous = this.doors[index];
      this.doors[index] = elevator.door;
      if (previous === undefined || previous > DOOR_CLOSED || elevator.door <= DOOR_CLOSED) return;
      const spot = this.sim.spots.get(elevator.spotId);
      if (!spot) return;
      const gain = inView(spot.x, spot.y, view, FURNITURE_MARGIN) ? 1 : OFFSCREEN_DING_GAIN;
      emit({ kind: 'elevator', gain, pan: panOf(spot.x, view) });
    });
  }

  /** Number of typists in view and the sum of their x (for the average pan). */
  private typists(view: ViewRect): { count: number; sumX: number } {
    let count = 0;
    let sumX = 0;
    for (const character of this.sim.chars.values()) {
      if (!typing(character) || !inView(character.x, character.y, view)) continue;
      count++;
      sumX += character.x;
    }
    return { count, sumX };
  }

  /** Bursts of keystrokes, more frequent the more people type on screen. */
  private keys(now: number, view: ViewRect, near: number, emit: Emit): void {
    if (now - this.keysAt < KEYS_TICK_MS) return;
    this.keysAt = now;
    const { count, sumX } = this.typists(view);
    if (!count || now < this.nextKeysAt) return;
    if (this.rng() > Math.min(KEYS_CHANCE_MAX, KEYS_CHANCE_BASE + KEYS_CHANCE_PER_TYPIST * count)) return;
    this.nextKeysAt = now + (KEYS_GAP_MIN_MS + this.rng() * KEYS_GAP_SPAN_MS) / Math.sqrt(Math.min(count, KEYS_TYPIST_CAP));
    emit({
      kind: 'keys',
      gain: near * Math.min(1, KEYS_GAIN_BASE + KEYS_GAIN_PER_TYPIST * count),
      pan: panOf(sumX / count, view),
      count: KEYS_COUNT_MIN + Math.floor(this.rng() * KEYS_COUNT_SPAN),
    });
  }

  /** Average position of a gathering's active players, or null when there are none. */
  private playersCenter(gathering: Gathering): { x: number; y: number } | null {
    let sumX = 0;
    let sumY = 0;
    let found = 0;
    for (const member of gathering.members) {
      if (member.role !== 'player' || member.left) continue;
      const character = this.sim.chars.get(member.id);
      if (!character) continue;
      sumX += character.x;
      sumY += character.y;
      found++;
    }
    return found ? { x: sumX / found, y: sumY / found } : null;
  }

  /** Ping-pong: a paddle hit (ends) or table bounce (middle) every half trip, as in the drawing. */
  private pingpong(gathering: Gathering, now: number, loudness: Loudness, emit: Emit): void {
    const segment = Math.floor(((now - gathering.startAt) % (PINGPONG_PERIOD * 2)) / (PINGPONG_PERIOD / 2));
    const previous = this.rally.get(gathering.id);
    this.rally.set(gathering.id, segment);
    if (previous !== undefined && previous !== segment)
      emit({ kind: segment % 2 === 0 ? 'pingpong' : 'table', gain: loudness.near, pan: loudness.pan });
  }

  /** Arcade beeps at random spacing. */
  private arcade(now: number, pan: number, near: number, emit: Emit): void {
    if (now < this.nextArcadeAt) return;
    this.nextArcadeAt = now + ARCADE_GAP_MIN_MS + this.rng() * ARCADE_GAP_SPAN_MS;
    emit({ kind: 'arcade', gain: near * ARCADE_GAIN, pan });
  }

  /** Ping-pong (paddle hits and bounces at the pace of the drawn ball) and the arcade. */
  private social(now: number, view: ViewRect, near: number, emit: Emit): void {
    const alive = new Set<number>();
    for (const gathering of this.sim.social.gatherings) {
      if (gathering.phase !== 'run') continue;
      if (gathering.kind !== 'pingpong' && gathering.kind !== 'arcade') continue;
      const center = this.playersCenter(gathering);
      if (!center || !inView(center.x, center.y, view, FURNITURE_MARGIN)) continue;
      const pan = panOf(center.x, view);
      if (gathering.kind === 'pingpong') {
        alive.add(gathering.id);
        this.pingpong(gathering, now, { pan, near }, emit);
      } else this.arcade(now, pan, near, emit);
    }
    for (const id of this.rally.keys()) if (!alive.has(id)) this.rally.delete(id);
  }
}
