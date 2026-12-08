// "Waiting for the shell to finish": PURE rules (testable without a DOM) for the office gag.
//
// Comic escalation by the age of the oldest shell the agent is waiting on:
// - 0-3 min   ('popcorn'):  leaning back with a bucket of popcorn, watching the terminal like a movie;
// - 3-10 min  ('restless'): the popcorn is gone; arms crossed and, now and then, a spin in the chair;
// - 10-25 min ('cobweb'):   cobweb in the corner (grows to 2x after 20 min) and yawns;
// - > 25 min  ('nap'):      naps on the desk, covered in cobwebs.
// Always: hourglass flipping above the head, monitor on 'progress' and a bubble "⏳ <label> · <time>".
import type { Activity, AgentStatus, ShellJob } from '../../../../shared/types.type';
import type { Dir, IconName } from '../../art/api.type';
import { tr } from '../../../../shared/i18n.module';

/** Stage of the waiting gag, from relaxed to asleep. */
export type ShellStage = 'popcorn' | 'restless' | 'cobweb' | 'nap';

/** Activity tool the server records when a shell finishes (agreed contract). */
export const SHELL_DONE_TOOL = 'ShellDone';

/** Wait age (ms) at which the agent turns restless. */
export const SHELL_RESTLESS_MS = 3 * 60_000;
/** Wait age (ms) at which a cobweb appears. */
export const SHELL_COBWEB_MS = 10 * 60_000;
/** Wait age (ms) at which the cobweb doubles in size. */
export const SHELL_COBWEB_BIG_MS = 20 * 60_000;
/** Wait age (ms) at which the agent falls asleep. */
export const SHELL_NAP_MS = 25 * 60_000;

/**
 * Foreground command: only counts as "waiting" after this long. Quick commands (ls, git status...)
 * do not take the character away from typing.
 */
export const FOREGROUND_WAIT_MS = 10_000;

/** Duration of a full chair spin ('restless' stage). */
export const SPIN_MS = 800;
/** Shortest gap between chair spins. */
export const SPIN_GAP_MIN_MS = 15_000;
/** Longest gap between chair spins. */
export const SPIN_GAP_MAX_MS = 25_000;
/** First spin shortly after the popcorn runs out (does not wait a whole gap). */
const SPIN_FIRST_MS = 2_500;

/** Duration of a yawn ('cobweb' stage). */
export const YAWN_MS = 1_300;
/** Shortest gap between yawns. */
export const YAWN_GAP_MIN_MS = 18_000;
/** Longest gap between yawns. */
export const YAWN_GAP_MAX_MS = 32_000;
const YAWN_FIRST_MS = 4_000;

/** The little rain cloud ('storm') floats a bit higher than other icons: the drops fall down to the head. */
export const STORM_LIFT = 3;

/** The hourglass flips every this many ms (alternates 'hourglass' / 'hourglass_flip'). */
export const HOURGLASS_FLIP_MS = 1_200;

/** In 'important' mode the bubble shows for this long after entering the state. */
export const SHELL_BUBBLE_ENTER_MS = 6_000;
/** In 'important' mode the bubble repeats every this many ms. */
export const SHELL_BUBBLE_EVERY_MS = 30_000;
/** In 'important' mode each repetition of the bubble stays visible this long. */
export const SHELL_BUBBLE_SHOW_MS = 4_000;
const BUBBLE_FADE_IN_MS = 150;
const BUBBLE_FADE_OUT_MS = 400;

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HASH_RANGE = 4294967296;
const MAX_PERIODIC_EVENTS = 10_000;
const QUARTER_TURNS = 4;
const SPIN_SALT = 1;
const YAWN_SALT = 2;

/** Stage of the gag for the wait age (ms). */
export function shellStage(ageMs: number): ShellStage {
  if (ageMs >= SHELL_NAP_MS) return 'nap';
  if (ageMs >= SHELL_COBWEB_MS) return 'cobweb';
  if (ageMs >= SHELL_RESTLESS_MS) return 'restless';
  return 'popcorn';
}

/** Integer scale of the cobweb: 0 = no cobweb, 1x after 10 min, 2x after 20 min. */
export function cobwebScale(ageMs: number): 0 | 1 | 2 {
  if (ageMs < SHELL_COBWEB_MS) return 0;
  return ageMs >= SHELL_COBWEB_BIG_MS ? 2 : 1;
}

/** Frame of the animated hourglass. */
export function hourglassIcon(now: number): IconName {
  return Math.floor(now / HOURGLASS_FLIP_MS) % 2 ? 'hourglass_flip' : 'hourglass';
}

// ------------------------------------------------------------------ agent shells

/** Does the job count? In the foreground, only commands without a result (background === false). */
function counts(job: ShellJob, foregroundOnly: boolean): boolean {
  return !foregroundOnly || job.background === false;
}

/** The oldest considered shell (no allocation). `foregroundOnly`: only the foreground ones. */
export function oldestShell(shells: readonly ShellJob[] | undefined, foregroundOnly: boolean): ShellJob | null {
  if (!shells) return null;
  let best: ShellJob | null = null;
  for (const job of shells) {
    if (!counts(job, foregroundOnly) || !Number.isFinite(job.startedAt)) continue;
    if (!best || job.startedAt < best.startedAt) best = job;
  }
  return best;
}

/** How many shells the agent is waiting on (same criterion as `oldestShell`). */
export function countShells(shells: readonly ShellJob[] | undefined, foregroundOnly: boolean): number {
  if (!shells) return 0;
  let total = 0;
  for (const job of shells) if (counts(job, foregroundOnly)) total++;
  return total;
}

/**
 * Has a foreground command been running for more than FOREGROUND_WAIT_MS? (status 'working' with a
 * long Bash still without a result: the agent is idle, watching the command run.)
 */
export function foregroundWaiting(shells: readonly ShellJob[] | undefined, now: number): boolean {
  const job = oldestShell(shells, true);
  return !!job && now - job.startedAt > FOREGROUND_WAIT_MS;
}

/**
 * Start (epoch ms) of an agent's wait in 'shell' mode: the oldest shell (foreground one when the
 * status is 'working'); with none listed, the moment the status changed.
 */
export function shellWaitSince(agent: { status: AgentStatus; shells?: ShellJob[]; statusSince: number }): number {
  const job = oldestShell(agent.shells, agent.status !== 'shell');
  return job ? job.startedAt : agent.statusSince;
}

/** Bubble label: the oldest shell's own label or a generic text. */
export function shellLabel(agent: { status: AgentStatus; shells?: ShellJob[] }): string {
  const foreground = agent.status !== 'shell';
  const job = oldestShell(agent.shells, foreground);
  const label = job?.label?.trim();
  if (label) return label;
  if (job?.kind === 'monitor') return tr('Monitorando um processo');
  return foreground ? tr('Comando no terminal') : tr('Comando em segundo plano');
}

/**
 * The agent's most recent 'ShellDone' Activity (the current one or among the recent ones - another
 * activity may have arrived in the same snapshot), or null. No allocation.
 */
export function latestShellDone(agent: { activity?: Activity; recent?: readonly Activity[] }): Activity | null {
  let best: Activity | null = agent.activity?.tool === SHELL_DONE_TOOL ? agent.activity : null;
  const recent = agent.recent;
  if (!recent) return best;
  for (let i = recent.length - 1; i >= 0; i--) {
    const entry = recent[i];
    if (entry.tool === SHELL_DONE_TOOL && (!best || entry.at > best.at)) best = entry;
  }
  return best;
}

/** Wait time in PT-BR (user-visible): "45 s", "3 min", "1 h 05". */
export function formatShellAge(durationMs: number): string {
  const seconds = Math.max(0, Math.floor(durationMs / MS_PER_SECOND));
  if (seconds < SECONDS_PER_MINUTE) return `${seconds} s`;
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const restMinutes = minutes % MINUTES_PER_HOUR;
  return `${hours} h ${restMinutes < 10 ? '0' : ''}${restMinutes}`;
}

/**
 * Key that changes exactly when the text of `formatShellAge` changes (the bubble only rebuilds its
 * string when needed - seconds in the first minute, then minutes).
 */
export function shellAgeKey(durationMs: number): number {
  const seconds = Math.max(0, Math.floor(durationMs / MS_PER_SECOND));
  return seconds < SECONDS_PER_MINUTE ? seconds : SECONDS_PER_MINUTE + Math.floor(seconds / SECONDS_PER_MINUTE);
}

/** Bubble text (the ⏳ is the bubble's icon). */
export function shellBubbleText(label: string, ageMs: number): string {
  return `${label} · ${formatShellAge(ageMs)}`;
}

/** Fade-in/fade-out envelope (0..1) of a window of `len` ms, evaluated `elapsed` ms into it. */
function windowAlpha(elapsed: number, len: number): number {
  return Math.max(0, Math.min(1, elapsed / BUBBLE_FADE_IN_MS, (len - elapsed) / BUBBLE_FADE_OUT_MS));
}

/**
 * Opacity (0..1) of the waiting bubble in 'important' mode, `sinceEnterMs` after entering the state:
 * visible during the first SHELL_BUBBLE_ENTER_MS; then for SHELL_BUBBLE_SHOW_MS every
 * SHELL_BUBBLE_EVERY_MS (shifted by `offsetMs`, so several characters' bubbles do not blink together).
 */
export function shellBubbleAlpha(sinceEnterMs: number, offsetMs = 0): number {
  if (sinceEnterMs < 0) return 0;
  if (sinceEnterMs < SHELL_BUBBLE_ENTER_MS) return windowAlpha(sinceEnterMs, SHELL_BUBBLE_ENTER_MS);
  const offset = ((offsetMs % SHELL_BUBBLE_EVERY_MS) + SHELL_BUBBLE_EVERY_MS) % SHELL_BUBBLE_EVERY_MS;
  // first repetition ~30 s after entering
  const sinceFirst = sinceEnterMs - SHELL_BUBBLE_EVERY_MS - offset;
  if (sinceFirst < 0) return 0;
  const inCycle = sinceFirst % SHELL_BUBBLE_EVERY_MS;
  return inCycle < SHELL_BUBBLE_SHOW_MS ? windowAlpha(inCycle, SHELL_BUBBLE_SHOW_MS) : 0;
}

// ------------------------------------------------------------------ spins and yawns

/** Deterministic pseudo-random number in [0, 1) for (seed, index, salt). */
export function unitHash(seed: number, k: number, salt: number): number {
  let hash = (seed ^ Math.imul(k + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca77)) >>> 0;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;
  return (hash >>> 0) / HASH_RANGE;
}

/** Schedule of a periodic gag event: when it is active and how often it repeats. */
export interface PeriodicSchedule {
  /** Wait age (ms) at which the events start being possible. */
  fromMs: number;
  /** Wait age (ms) at which the events stop. */
  toMs: number;
  /** Delay (ms) after `fromMs` before the first event. */
  firstMs: number;
  /** Shortest random gap (ms) between events. */
  gapMin: number;
  /** Longest random gap (ms) between events. */
  gapMax: number;
  /** Duration (ms) of each event. */
  durMs: number;
  /** Salt that decorrelates the gap sequence from other schedules. */
  salt: number;
}

const SPIN_SCHEDULE: PeriodicSchedule = {
  fromMs: SHELL_RESTLESS_MS,
  toMs: SHELL_COBWEB_MS,
  firstMs: SPIN_FIRST_MS,
  gapMin: SPIN_GAP_MIN_MS,
  gapMax: SPIN_GAP_MAX_MS,
  durMs: SPIN_MS,
  salt: SPIN_SALT,
};

const YAWN_SCHEDULE: PeriodicSchedule = {
  fromMs: SHELL_COBWEB_MS,
  toMs: SHELL_NAP_MS,
  firstMs: YAWN_FIRST_MS,
  gapMin: YAWN_GAP_MIN_MS,
  gapMax: YAWN_GAP_MAX_MS,
  durMs: YAWN_MS,
  salt: YAWN_SALT,
};

/**
 * Phase (0..1) of a periodic event at `ageMs`, or -1 outside it. Events of `durMs` start at
 * `fromMs + firstMs` and repeat with gaps drawn (by seed) in [gapMin, gapMax], only while
 * `ageMs < toMs`. No allocation (short loop: a few dozen iterations in the worst case).
 */
export function periodicPhase(ageMs: number, schedule: PeriodicSchedule, seed: number): number {
  const { fromMs, toMs, firstMs, gapMin, gapMax, durMs, salt } = schedule;
  if (ageMs < fromMs || ageMs >= toMs) return -1;
  let start = fromMs + firstMs;
  for (let k = 0; start <= ageMs && k < MAX_PERIODIC_EVENTS; k++) {
    if (ageMs < start + durMs) return (ageMs - start) / durMs;
    start += gapMin + unitHash(seed, k, salt) * (gapMax - gapMin);
  }
  return -1;
}

/** Phase (0..1) of the chair spin, or -1. Spins every 15-25 s in the 'restless' stage. */
export function spinPhase(ageMs: number, seed: number): number {
  return periodicPhase(ageMs, SPIN_SCHEDULE, seed);
}

/** Phase (0..1) of a yawn, or -1. Now and then in the 'cobweb' stage. */
export function yawnPhase(ageMs: number, seed: number): number {
  return periodicPhase(ageMs, YAWN_SCHEDULE, seed);
}

/** Clockwise as seen from above: north -> east -> south -> west. */
const CLOCKWISE: readonly Dir[] = ['up', 'right', 'down', 'left'];

/**
 * Direction during the spin (phase 0..1): one full clockwise turn, a quarter at a time,
 * ending back at `base`.
 */
export function spinDir(phase: number, base: Dir): Dir {
  if (phase < 0) return base;
  const baseIndex = CLOCKWISE.indexOf(base);
  const quarter = Math.min(QUARTER_TURNS - 1, Math.floor(phase * QUARTER_TURNS));
  return CLOCKWISE[(baseIndex + quarter + 1) % QUARTER_TURNS];
}
