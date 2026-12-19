// Behavior decisions - PURE functions (testable without a DOM).
import type { ActivityKind, AgentKind, AgentStatus, ShellJob } from '../../../../shared/types.type';
import type { ScreenMode } from '../../art/api.type';
import type { WorldOptions } from '../api.module';
import type { SpotDef } from '../layout/types.type';
import { foregroundWaiting } from './shell.module';

/**
 * High-level mode of the character (derived from the agent's status).
 * 'shell' = waiting for a shell to finish: stays at the desk (no wandering) with the waiting gag (sim/shell.module.ts).
 */
export type Mode = 'work' | 'wait' | 'idle' | 'shell' | 'deliver' | 'leave';

/** Extra facts that decide the character's mode besides the status. */
export interface ModeOptions {
  kind: AgentKind;
  missing?: boolean;
  parentGone?: boolean;
  shells?: readonly ShellJob[];
  now?: number;
}

/** Working, but standing still waiting on a long foreground command, counts as 'shell'. */
function workingMode(opts: ModeOptions): Mode {
  return opts.now !== undefined && foregroundWaiting(opts.shells, opts.now) ? 'shell' : 'work';
}

/** Mode of a live (not done, not leaving) agent by status; statuses not listed are 'idle'. */
const LIVE_MODE: Partial<Record<AgentStatus, (opts: ModeOptions) => Mode>> = {
  waiting: () => 'wait',
  shell: () => 'shell',
  working: workingMode,
};

/** Mode of a character for the agent's status and context. */
export function modeFor(status: AgentStatus, opts: ModeOptions): Mode {
  if (opts.missing || status === 'offline') return 'leave';
  if (status === 'done') return opts.kind === 'sub' ? 'deliver' : 'idle';
  if (opts.kind === 'sub' && opts.parentGone) return 'leave';
  return LIVE_MODE[status]?.(opts) ?? 'idle';
}

/** What the monitor of someone working shows, by activity kind ('other' and unknown fall back to 'code'). */
const SCREEN_MODE: Readonly<Record<ActivityKind, ScreenMode>> = {
  edit: 'code',
  write: 'code',
  think: 'code',
  other: 'code',
  run: 'terminal',
  test: 'terminal',
  git: 'terminal',
  web: 'browser',
  browser: 'browser',
  mcp: 'browser',
  search: 'search',
  read: 'docs',
  respond: 'docs',
  compact: 'docs',
  plan: 'tasks',
  skill: 'tasks',
  communicate: 'chat',
  ask: 'chat',
  prompt: 'chat',
  delegate: 'chat',
  wait: 'alert',
  error: 'alert',
  done: 'idle',
};

/** What appears on the monitor of someone working, by the kind of the activity. */
export function screenModeFor(kind: ActivityKind | undefined): ScreenMode {
  return (kind && SCREEN_MODE[kind]) || 'code';
}

/** Something an idle character may decide to go do. */
export type IdleActivity =
  | 'coffee'
  | 'water'
  | 'bathroom'
  | 'lounge'
  | 'pingpong'
  | 'talk'
  | 'window'
  | 'shelf'
  | 'stretch'
  | 'arcade'
  | 'snack'
  | 'mirror'
  | 'phone';

/** Default draw weight of each idle activity. */
export const IDLE_WEIGHTS: Readonly<Record<IdleActivity, number>> = {
  coffee: 18,
  water: 12,
  bathroom: 8,
  lounge: 12,
  pingpong: 9,
  talk: 13,
  window: 7,
  shelf: 6,
  stretch: 8,
  arcade: 5,
  snack: 5,
  mirror: 3,
  phone: 6,
};

/** Weighted draw among the available activities (`avail[kind] === false` excludes). */
export function pickIdleActivity(
  rng: () => number,
  avail: Partial<Record<IdleActivity, boolean>> = {},
  weights: Readonly<Record<IdleActivity, number>> = IDLE_WEIGHTS,
): IdleActivity | null {
  const kinds = Object.keys(IDLE_WEIGHTS) as IdleActivity[];
  let total = 0;
  for (const kind of kinds) if (avail[kind] !== false) total += weights[kind];
  if (total <= 0) return null;
  let roll = rng() * total;
  for (const kind of kinds) {
    if (avail[kind] === false) continue;
    roll -= weights[kind];
    if (roll < 0) return kind;
  }
  return null;
}

/** [min, max] ms an idle character stays seated, by liveliness. */
const SIT_RANGE: Record<WorldOptions['liveliness'], [number, number]> = {
  calm: [16_000, 42_000],
  normal: [6_000, 20_000],
  lively: [3_000, 10_000],
};

/** How long the idle character sits at the desk before the next stroll. */
export function idleSitMs(rng: () => number, liveliness: WorldOptions['liveliness']): number {
  const [min, max] = SIT_RANGE[liveliness] ?? SIT_RANGE.normal;
  return min + rng() * (max - min);
}

/** Idle for longer than this: naps at the desk and stops wandering. */
export const LONG_IDLE_MS = 10 * 60_000;

/** Has the agent been idle long enough to nap at the desk? */
export function isLongIdle(status: AgentStatus, statusSince: number, now: number): boolean {
  return status === 'idle' && now - statusSince > LONG_IDLE_MS;
}

/** Rank used for desks that have none, so they sort last. */
const UNRANKED_DESK = 99;
/** Fallback spot kinds, in order of preference, when no desk is free. */
const FALLBACK_SEATS = ['stool', 'nook', 'stand'] as const;

/**
 * Workplace: a free desk (by order of preference); with no desk, a stool from the meeting corner,
 * then the room's armchair/puff and, finally, a standing spot.
 */
export function chooseSeat(spots: readonly SpotDef[], isFree: (id: string) => boolean, _kind: AgentKind): SpotDef | null {
  const desks = spots
    .filter((spot) => spot.kind === 'desk' && isFree(spot.id))
    .sort((first, second) => (first.rank ?? UNRANKED_DESK) - (second.rank ?? UNRANKED_DESK));
  if (desks.length) return desks[0];
  for (const kind of FALLBACK_SEATS) {
    const free = spots.find((spot) => spot.kind === kind && isFree(spot.id));
    if (free) return free;
  }
  return null;
}

/** Path length (tiles) above which a character runs to the desk, by mode; modes not listed never run. */
const RUN_THRESHOLD_TILES: Readonly<Record<Mode, number>> = {
  wait: 2,
  work: 12,
  shell: 20,
  idle: Infinity,
  deliver: Infinity,
  leave: Infinity,
};

/** Runs to the desk if far away (or whenever the user is needed). Waiting on a shell: only if very far. */
export function shouldRun(pathTiles: number, mode: Mode): boolean {
  return pathTiles > RUN_THRESHOLD_TILES[mode];
}

/** Room state on the sign and the light: someone needs you, someone works, all idle (rest) or empty. */
export type RoomActivity = 'waiting' | 'busy' | 'rest' | 'empty';

/** Room activity from the statuses of the agents that belong to it. */
export function roomActivity(statuses: Iterable<AgentStatus>): RoomActivity {
  let any = false;
  let busy = false;
  for (const status of statuses) {
    if (status === 'waiting') return 'waiting';
    if (status === 'working' || status === 'shell') busy = true;
    if (status !== 'offline') any = true;
  }
  if (busy) return 'busy';
  return any ? 'rest' : 'empty';
}

/** Is this the last character (not leaving) belonging to the room? */
export function isLastInRoom(roomId: string, selfId: string, chars: Iterable<{ id: string; roomId: string; leaving: boolean }>): boolean {
  for (const other of chars) if (other.id !== selfId && other.roomId === roomId && !other.leaving) return false;
  return true;
}

/** State of a room considered for dismantling. */
export interface DismantleState {
  listed: boolean;
  occupants: number;
  lightOn: boolean;
  dark: boolean;
  unlistedForMs: number;
}

/** A room can be dismantled: the server does not list it, nobody inside and the light off for a while. */
export function canDismantle(room: DismantleState, delayMs: number): boolean {
  return !room.listed && room.occupants === 0 && !room.lightOn && room.dark && room.unlistedForMs >= delayMs;
}

/** A step of a light animation: below `untilMs` the level is `level`. */
type LightStep = readonly [untilMs: number, level: number];

/** Turning on: flickers a few times before settling. */
const LIGHT_ON_STEPS: readonly LightStep[] = [
  [70, 0.75],
  [160, 0.1],
  [220, 0.9],
  [330, 0.25],
];
/** Turning off: a slight shake before the fade. */
const LIGHT_OFF_STEPS: readonly LightStep[] = [
  [60, 0.55],
  [120, 0.95],
];
const LIGHT_ON_RAMP_START_MS = 330;
const LIGHT_ON_RAMP_FROM = 0.25;
const LIGHT_ON_RAMP_MS = 220;
const LIGHT_OFF_FADE_START_MS = 120;
const LIGHT_OFF_FADE_FROM = 0.95;
const LIGHT_OFF_FADE_MS = 480;

/** Level of the first step that has not ended yet, or undefined when all have. */
function stepLevel(steps: readonly LightStep[], elapsedMs: number): number | undefined {
  return steps.find(([untilMs]) => elapsedMs < untilMs)?.[1];
}

/**
 * Light level (0-1) of the turn-on/turn-off animation.
 * On: flickers a few times before settling. Off: slight shake and a ~0.6 s fade.
 */
export function lightLevel(turningOn: boolean, elapsedMs: number): number {
  const elapsed = Math.max(0, elapsedMs);
  if (turningOn) {
    return stepLevel(LIGHT_ON_STEPS, elapsed) ?? Math.min(1, LIGHT_ON_RAMP_FROM + (elapsed - LIGHT_ON_RAMP_START_MS) / LIGHT_ON_RAMP_MS);
  }
  return (
    stepLevel(LIGHT_OFF_STEPS, elapsed) ?? Math.max(0, LIGHT_OFF_FADE_FROM * (1 - (elapsed - LIGHT_OFF_FADE_START_MS) / LIGHT_OFF_FADE_MS))
  );
}
