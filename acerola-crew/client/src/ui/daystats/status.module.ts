// "Meu dia": the status vocabulary of the panel and the stacked-bar arithmetic shared by every chart. Pure functions (no DOM),
// tested through ui/daystats-model.module.test.ts.
import { TIMED_STATUSES, type StatusMs, type TimedStatus } from '../../../../shared/daystats.module';
import { tr } from '../../../../shared/i18n.module';

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const PERCENT = 100;

/** Status labels in the panel (the same vocabulary as the office, from the point of view of whoever waits). */
export const STATUS_TEXT: Record<TimedStatus, string> = {
  waiting: tr('Esperando você'),
  working: tr('Trabalhando'),
  idle: tr('Ocioso'),
  shell: tr('Esperando o shell'),
};

/**
 * Agent time: "12 s", "3 min", "2 h 10 min" and, past one day, "27 h 5 min" (the sum of several agents
 * goes past 24 h without turning into "days").
 */
export function formatAgentTime(duration: number): string {
  const value = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  if (value < MINUTE_MS) return `${Math.floor(value / SECOND_MS)} s`;
  if (value < HOUR_MS) return `${Math.floor(value / MINUTE_MS)} min`;
  const hours = Math.floor(value / HOUR_MS);
  const minutes = Math.floor((value % HOUR_MS) / MINUTE_MS);
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

/** Visible statuses (the legend turns each one on and off), always in stacking order. */
export type Visible = ReadonlySet<TimedStatus>;

/** Every status visible. */
export const ALL_VISIBLE: Visible = new Set(TIMED_STATUSES);

/** Sum of the visible statuses of `ms`. */
export function visibleTotal(statusMs: StatusMs, visible: Visible): number {
  return TIMED_STATUSES.reduce((total, status) => total + (visible.has(status) ? statusMs[status] : 0), 0);
}

/** One piece of a stacked bar. */
export interface Segment {
  status: TimedStatus;
  ms: number;
  /** Width (or height) in % of the scale. */
  pct: number;
}

/** Pieces of a stacked bar (only the visible, non-empty statuses), in % of `scale`. */
export function segments(statusMs: StatusMs, visible: Visible, scale: number): Segment[] {
  if (!(scale > 0)) return [];
  return TIMED_STATUSES.filter((status) => visible.has(status) && statusMs[status] > 0).map((status) => ({
    status,
    ms: statusMs[status],
    pct: (statusMs[status] / scale) * PERCENT,
  }));
}

/** Sentence with each status (for screen readers and tables): the status name and its time, separated by commas. */
export function statusSummary(statusMs: StatusMs, visible: Visible = ALL_VISIBLE): string {
  const parts = TIMED_STATUSES.filter((status) => visible.has(status) && statusMs[status] > 0).map(
    (status) => `${STATUS_TEXT[status].toLowerCase()} ${formatAgentTime(statusMs[status])}`,
  );
  return parts.length ? parts.join(', ') : tr('sem tempo registrado');
}
