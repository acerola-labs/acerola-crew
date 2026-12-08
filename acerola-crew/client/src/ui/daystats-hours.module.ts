// "Meu dia": the per-hour columns and their "round" vertical axis. Pure functions (no DOM), tested through
// ui/daystats-model.module.test.ts.
import type { HourDayStats, StatusMs } from '../../../shared/daystats.module';
import { segments, statusSummary, visibleTotal, type Segment, type Visible } from './daystats-status.module';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 1440;
/** From this axis top (minutes), the ticks are multiples of an hour (or half an hour) instead of 5 minutes. */
const HOURLY_TICKS_FROM_MINUTES = 120;
/** Every how many hours the X axis has a label. */
const DEFAULT_LABEL_EVERY_HOURS = 3;
/** The tick counts tried, best first. */
const TICK_COUNTS = [4, 3, 2];

/** The vertical axis of a chart. */
export interface AxisScale {
  /** Top of the axis (ms). */
  max: number;
  /** Ticks (ms), from bottom to top, without the zero. */
  ticks: number[];
}

const NICE_MINUTES = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720, 960, 1200, 1440];

/** The tick unit (minutes) to try for an axis top: hours or half hours from 2 h up, 5 minutes below that. */
function tickUnits(topMinutes: number): number[] {
  return topMinutes >= HOURLY_TICKS_FROM_MINUTES ? [60, 30] : [5];
}

/** How many equal parts split an axis top into round ticks (1 when none does). */
function tickParts(topMinutes: number): number {
  for (const unit of tickUnits(topMinutes)) {
    const parts = TICK_COUNTS.find((count) => Number.isInteger(topMinutes / count) && (topMinutes / count) % unit === 0);
    if (parts) return parts;
  }
  return 1;
}

/** "Round" vertical axis for `value` (agent ms in an hour; goes past 60 min with several agents). */
export function niceAxis(value: number): AxisScale {
  const minutes = Math.max(1, value / MINUTE_MS);
  const top = NICE_MINUTES.find((candidate) => candidate >= minutes) ?? Math.ceil(minutes / MINUTES_PER_DAY) * MINUTES_PER_DAY;
  // 2 to 4 ticks in equal, round parts.
  const parts = tickParts(top);
  const step = top / parts;
  return { max: top * MINUTE_MS, ticks: Array.from({ length: parts }, (_, i) => (i + 1) * step * MINUTE_MS) };
}

/** Short label of an axis tick: "30 min", "1 h", "1 h 30", "2 h". */
export function axisLabel(duration: number): string {
  const totalMinutes = Math.round(duration / MINUTE_MS);
  if (totalMinutes < MINUTES_PER_HOUR) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  return minutes ? `${hours} h ${String(minutes).padStart(2, '0')}` : `${hours} h`;
}

/** One column of the per-hour chart. */
export interface HourColumn {
  t: number;
  hour: number;
  ms: StatusMs;
  total: number;
  segments: Segment[];
  /** "14h–15h" */
  range: string;
  label: string;
  /** Hour in progress (only on today). */
  now: boolean;
  /** Hour that has not come yet (today, after now). */
  future: boolean;
  /** Label of the X axis in this column (every `every` hours). */
  tick: boolean;
}

/** The columns of the per-hour chart and their axis. */
export function hourColumns(
  hours: readonly HourDayStats[],
  visible: Visible,
  now: number,
  every = DEFAULT_LABEL_EVERY_HOURS,
): { columns: HourColumn[]; axis: AxisScale } {
  const axis = niceAxis(Math.max(0, ...hours.map((hour) => visibleTotal(hour.ms, visible))));
  const columns = hours.map((hour, index) => {
    const range = `${hour.hour}h–${(hour.hour + 1) % HOURS_PER_DAY}h`;
    return {
      t: hour.t,
      hour: hour.hour,
      ms: hour.ms,
      total: visibleTotal(hour.ms, visible),
      segments: segments(hour.ms, visible, axis.max),
      range,
      label: `${range}: ${statusSummary(hour.ms, visible)}`,
      now: now >= hour.t && now < (hours[index + 1]?.t ?? hour.t + HOUR_MS),
      future: hour.t > now,
      tick: hour.hour % every === 0,
    };
  });
  return { columns, axis };
}
