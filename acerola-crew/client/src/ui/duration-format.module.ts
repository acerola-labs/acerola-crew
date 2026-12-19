// Time formatting in the active language (PT-BR by default): relative times, durations, countdowns, clocks and dates.
// Pure functions (no DOM), tested through ui/format.module.test.ts.
import { intlLocale, tr } from '../../../shared/i18n.module';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
/** One calendar day in milliseconds. */
export const DAY = 24 * HOUR;

/** Ages below this read as "now" in relative times. */
const JUST_NOW_MS = 5 * SECOND;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;

const LOCALE = intlLocale();

// 24-hour clock in every language (in English, AM/PM does not fit the feed column).
const clockFormat = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const clockSecondsFormat = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const weekdayFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Relative time in the past: "now", then seconds, minutes, hours and days ago (in the active language). */
export function relativeTime(time: number, now: number): string {
  const diff = now - time;
  if (!Number.isFinite(diff) || diff < JUST_NOW_MS) return tr('agora');
  if (diff < MINUTE) return tr('há {0} s', [Math.floor(diff / SECOND)]);
  if (diff < HOUR) return tr('há {0} min', [Math.floor(diff / MINUTE)]);
  if (diff < DAY) return tr('há {0} h', [Math.floor(diff / HOUR)]);
  return tr('há {0} d', [Math.floor(diff / DAY)]);
}

/** Hours and the minutes left over inside the hour, for a duration under one day. */
function hoursAndMinutes(duration: number): { hours: number; minutes: number } {
  return { hours: Math.floor(duration / HOUR), minutes: Math.floor((duration % HOUR) / MINUTE) };
}

/** Days and the hours left over inside the day. */
function daysAndHours(duration: number): { days: number; hours: number } {
  return { days: Math.floor(duration / DAY), hours: Math.floor((duration % DAY) / HOUR) };
}

/** Readable duration: "12 s", "3 min", "2 h 10 min", "3 d 4 h". */
export function formatDuration(duration: number): string {
  const value = Math.max(0, duration);
  if (value < MINUTE) return `${Math.floor(value / SECOND)} s`;
  if (value < HOUR) return `${Math.floor(value / MINUTE)} min`;
  if (value < DAY) {
    const { hours, minutes } = hoursAndMinutes(value);
    return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  const { days, hours } = daysAndHours(value);
  return hours ? tr('{0} d {1} h', [days, hours]) : tr('{0} d', [days]);
}

/**
 * Stopwatch for something still running: "0:07", "12:31", "1:02:10"; from 1 day on, "1 d 2 h".
 * Changes every second (good for "time running"); negative values (clocks out of sync) become "0:00".
 */
export function formatElapsed(duration: number): string {
  const value = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  if (value >= DAY) return formatDuration(value);
  const total = Math.floor(value / SECOND);
  const hours = Math.floor(total / SECONDS_PER_HOUR);
  const minutes = Math.floor((total % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = String(total % SECONDS_PER_MINUTE).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** Countdown: "em 2 h 10 min", "em 5 min", "em menos de 1 min", "agora". */
export function formatCountdown(target: number, now: number): string {
  const diff = target - now;
  if (diff <= 0) return tr('agora');
  if (diff < MINUTE) return tr('em menos de 1 min');
  return tr('em {0}', [formatDuration(diff)]);
}

/** Local midnight of the day that contains `time`. */
function startOfDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** How many calendar days (local time) separate `time` from `now` (0 = same day). */
export function calendarDayDiff(time: number, now: number): number {
  return Math.round((startOfDay(time) - startOfDay(now)) / DAY);
}

/** Clock text of a moment ("14:30"), without seconds. */
export function clockText(time: number): string {
  return clockFormat.format(time);
}

/** "qui., 20:00": short weekday and clock, for a moment more than a day away. */
export function weekdayAndClock(time: number): string {
  return `${weekdayFormat.format(time)}, ${clockFormat.format(time)}`;
}

/**
 * When a usage window resets: the clock time today, "tomorrow" plus the clock time, or the weekday and the clock time.
 * A moment already in the past gives "" (a reset in the past is never shown as if it were the next one).
 */
export function formatResetAt(resetsAt: number, now: number): string {
  if (!Number.isFinite(resetsAt) || resetsAt <= now) return '';
  const time = clockFormat.format(resetsAt);
  const days = calendarDayDiff(resetsAt, now);
  if (days <= 0) return tr('às {0}', [time]);
  if (days === 1) return tr('amanhã às {0}', [time]);
  return weekdayAndClock(resetsAt);
}

/** Compact duration for tiny spaces: "45s", "29min", "1h29", "2h", "3d4h". */
export function compactDuration(duration: number): string {
  const value = Math.max(0, duration);
  if (value < MINUTE) return `${Math.floor(value / SECOND)}s`;
  if (value < HOUR) return `${Math.floor(value / MINUTE)}min`;
  if (value < DAY) {
    const { hours, minutes } = hoursAndMinutes(value);
    return minutes ? `${hours}h${String(minutes).padStart(2, '0')}` : `${hours}h`;
  }
  const { days, hours } = daysAndHours(value);
  return hours ? tr('{0}d{1}h', [days, hours]) : tr('{0}d', [days]);
}

/** "14:30:05" */
export function formatClock(time: number, withSeconds = true): string {
  return (withSeconds ? clockSecondsFormat : clockFormat).format(time);
}

/** "06 de out., 14:30" */
export function formatDateTime(time: number): string {
  return dateTimeFormat.format(time);
}
