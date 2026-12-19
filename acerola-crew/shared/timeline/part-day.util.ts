// The calendar days of the timeline: the local-day key that names a day file, and day arithmetic.

const MIN_YEAR = 2000;
const MONTHS_PER_YEAR = 12;
/** Noon: far from midnight on both sides, so a daylight-saving jump cannot change the calendar day. */
const NOON = 12;

const pad2 = (value: number): string => String(value).padStart(2, '0');

/** Local day of an instant, in the format of the file name (YYYY-MM-DD). */
export function dayKey(instant: number): string {
  const date = new Date(instant);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** YYYY-MM-DD of a date that exists in the calendar (it is the only format accepted as a file name). */
export function isDayKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < MIN_YEAR || month < 1 || month > MONTHS_PER_YEAR || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Local midnight of the day `key` (epoch ms). */
export function dayStart(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).getTime();
}

/** The day `offset` days before/after `key` (calendar arithmetic: immune to daylight-saving time). */
export function shiftDay(key: string, offset: number): string {
  const [year, month, day] = key.split('-').map(Number);
  return dayKey(new Date(year, month - 1, day + offset, NOON).getTime());
}
