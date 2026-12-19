// Presentation of a plan usage window (5-hour and weekly limits) and the helpers that classify a usage percentage.
// Pure functions (no DOM), tested through ui/format.module.test.ts.
import { tr } from '../../../../shared/i18n.module';
import {
  calendarDayDiff,
  clockText,
  compactDuration,
  DAY,
  formatCountdown,
  formatResetAt,
  weekdayAndClock,
} from '../duration-format.module';

const HOUR_MS = 60 * 60_000;
/** Duration of the short usage window of the plan. */
export const FIVE_HOURS_MS = 5 * HOUR_MS;
/** Duration of the weekly usage window of the plan. */
export const WEEK_MS = 7 * DAY;

/** Usage percentage from which a window is critical. */
const CRITICAL_PERCENT = 80;
/** Usage percentage from which a window is a warning. */
const WARNING_PERCENT = 50;
const MAX_PERCENT = 100;

/** Presentation of a plan usage window, already taking the age of the numbers into account. */
export interface UsageWindowView {
  /** Percentage 0-100; null when the window renewed after the reading (the current usage is unknown). */
  pct: number | null;
  /** The window already reset since the numbers were read. */
  renewed: boolean;
  /** Next reset: a countdown (under 24 h), "tomorrow, 13:49" or "weekday, 13:49" in the active language; "" if unknown. */
  reset: string;
  /** Compact countdown to the reset ("1h29"), for small screens; "" if unknown. */
  resetShort: string;
  /** Full sentence for tooltips and screen readers. */
  summary: string;
}

/** Usage percentage clamped to 0-100 and rounded. */
export function clampPercent(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.round(Math.min(MAX_PERCENT, Math.max(0, value)));
}

/** Color band of a usage percentage. */
export type UsageLevel = 'ok' | 'warn' | 'crit';

/** Color band of the usage: green < 50%, amber 50-80%, red >= 80%. */
export function usageLevel(utilization: number): UsageLevel {
  if (utilization >= CRITICAL_PERCENT) return 'crit';
  if (utilization >= WARNING_PERCENT) return 'warn';
  return 'ok';
}

/** Text of the next reset: a countdown under 24 h, otherwise tomorrow or the weekday, plus the clock time. */
function resetText(resetsAt: number, now: number): string {
  if (resetsAt - now < DAY) return formatCountdown(resetsAt, now);
  if (calendarDayDiff(resetsAt, now) === 1) return tr('amanhã, {0}', [clockText(resetsAt)]);
  return weekdayAndClock(resetsAt);
}

/** The view of a window that already reset after the reading. */
function renewedView(): UsageWindowView {
  return {
    pct: null,
    renewed: true,
    reset: tr('renovada'),
    resetShort: tr('renovada'),
    summary: tr('renovada depois da última leitura (uso atual desconhecido)'),
  };
}

/**
 * `windowMs` is the duration of the plan window: without a reset time, numbers read longer ago than that
 * no longer hold (the window certainly renewed).
 */
export function usageWindowView(
  win: { utilization: number; resetsAt?: number } | undefined,
  fetchedAt: number,
  now: number,
  windowMs: number,
): UsageWindowView | null {
  if (!win) return null;
  const resetsAt = win.resetsAt !== undefined && Number.isFinite(win.resetsAt) ? win.resetsAt : undefined;
  const renewed = resetsAt !== undefined ? resetsAt <= now : now - fetchedAt >= windowMs;
  if (renewed) return renewedView();
  const pct = clampPercent(win.utilization);
  if (resetsAt === undefined) return { pct, renewed: false, reset: '', resetShort: '', summary: tr('{0}% usado', [pct]) };
  return {
    pct,
    renewed: false,
    reset: resetText(resetsAt, now),
    resetShort: compactDuration(resetsAt - now),
    summary: tr('{0}% usado · reinicia {1} ({2})', [pct, formatResetAt(resetsAt, now), formatCountdown(resetsAt, now)]),
  };
}
