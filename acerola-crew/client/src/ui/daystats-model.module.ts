// "Meu dia": pure functions of the panel (no DOM), tested in ui/daystats-model.module.test.ts. They receive the DayStats from
// the API (shared/daystats.ts) and return what the screen draws: highlights, stacked bars with a common scale, per-hour
// columns with a "round" axis, the share of each account, the ranking of waits and the labels. The pieces live in their own
// modules and are re-exported here; this file keeps the day picker, the URLs and the refresh rules.
import { totalMs, type DayStats, type StatsSource } from '../../../shared/daystats.module';
import { intlLocale, tr } from '../../../shared/i18n.module';

export { highlights, type Highlights } from './daystats-highlights.module';
export { axisLabel, hourColumns, niceAxis, type AxisScale, type HourColumn } from './daystats-hours.module';
export { accountCards, roomRows, statusTable, waitRows, type AccountCard, type RoomRow, type WaitRow } from './daystats-rows.module';
export {
  ALL_VISIBLE,
  formatAgentTime,
  segments,
  STATUS_TEXT,
  statusSummary,
  visibleTotal,
  type Segment,
  type Visible,
} from './daystats-status.module';

const MS_PER_DAY = 86_400_000;

const weekdayFormat = new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });

/** Midnight UTC of a "YYYY-MM-DD" key. */
function utcDay(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/** "Hoje", "Ontem" or "qui., 01/10" (the date from "YYYY-MM-DD", without depending on the time zone). */
export function dayLabel(day: string, today: string): string {
  if (day === today) return tr('Hoje');
  const time = utcDay(day);
  if (utcDay(today) - time === MS_PER_DAY) return tr('Ontem');
  return weekdayFormat.format(time);
}

/** URL of the stats of a day (optionally from a given source). */
export function statsUrl(day: string, timeZone: string, source?: StatsSource): string {
  const query = new URLSearchParams({ day, tz: timeZone });
  if (source) query.set('source', source);
  return `/api/stats?${query}`;
}

/** URL of the list of days that have stats. */
export function daysUrl(timeZone: string): string {
  return `/api/stats/days?${new URLSearchParams({ tz: timeZone })}`;
}

/** The panel refreshes on its own only while open and on today. */
export function shouldRefresh(open: boolean, day: string, today: string): boolean {
  return open && day === today;
}

/** Does the day have nothing to show? */
export function isEmptyDay(stats: DayStats): boolean {
  return totalMs(stats.totals.ms) === 0 && stats.totals.counts.tokensIn === 0 && stats.waits.length === 0;
}
