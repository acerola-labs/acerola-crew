// Pure rules of the timelapse player (ui/timelapse.component.ts): the speeds, the labels of days and hours, and the hour
// marks of the ruler. Tested in ui/timelapse.component.test.ts.
import { dayStart, shiftDay } from '../../../../shared/timeline/timeline.module';
import { formatClock } from '../format.module';
import { intlLocale, tr } from '../../../../shared/i18n.module';

/** Playback speeds: seconds of the recorded day per second of real time. */
export const SPEEDS = [60, 180, 600] as const;
/** One of the playback speeds. */
export type Speed = (typeof SPEEDS)[number];
/** Speed the player starts with. */
export const DEFAULT_SPEED: Speed = 180;

const MS_PER_HOUR = 3_600_000;
/** Hour steps the ruler may use, and the most marks it shows. */
const TICK_STEPS = [1, 2, 3, 4, 6];
const MAX_TICKS = 6;
const WIDEST_TICK_STEP = 12;

const dayFormat = new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short' });

/** Clock text (hours and minutes) of an instant. */
export const clockLabel = (instant: number): string => formatClock(instant, false);

/** "Today", "Yesterday" or "Tue, Oct 6" (in the active language). */
export function dayLabel(day: string, today: string): string {
  if (day === today) return tr('Hoje');
  if (day === shiftDay(today, -1)) return tr('Ontem');
  return dayFormat.format(dayStart(day));
}

/** Full hours for the ruler marks: at most ~6, every 1, 2, 3, 4 or 6 hours. */
export function hourTicks(from: number, until: number): number[] {
  const span = (until - from) / MS_PER_HOUR;
  const step = TICK_STEPS.find((candidate) => span / candidate <= MAX_TICKS) ?? WIDEST_TICK_STEP;
  const ticks: number[] = [];
  const cursor = new Date(from);
  cursor.setMinutes(0, 0, 0);
  for (let instant = cursor.getTime(); instant <= until;) {
    if (instant > from && new Date(instant).getHours() % step === 0) ticks.push(instant);
    cursor.setHours(cursor.getHours() + 1);
    instant = cursor.getTime();
  }
  return ticks;
}

/** "180× — 1 min of playback = 3 h of the day". */
export function speedHint(speed: Speed): string {
  return tr('{0}× — 1 min de reprodução = {1} h do dia', [speed, speed / 60]);
}
