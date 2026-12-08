import { tr } from '../i18n.module';
import { HOUR_MS } from './stats-limits.config';

const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A plausible IANA name ("America/Sao_Paulo", "UTC", "Etc/GMT+3"): Intl confirms it afterwards. */
const TIME_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/;
const MAX_TIME_ZONE_LENGTH = 64;
const FALLBACK_TIME_ZONE = 'UTC';
const FIRST_DAY_YEAR = 1970;
const DAY_START_STEP_MS = 15 * 60_000;
const DAY_START_MAX_STEPS = 16;

const formatterCache = new Map<string, Intl.DateTimeFormat>();
/** Time zones kept in the cache (the name comes from a query string: case variations must not grow it without bound). */
const FORMATTER_CACHE_MAX = 64;

/** The calendar fields of an instant as seen in one time zone. */
interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Which field of LocalParts each part reported by Intl fills. */
const FIELD_OF_PART: Partial<Record<Intl.DateTimeFormatPartTypes, keyof LocalParts>> = {
  year: 'year',
  month: 'month',
  day: 'day',
  hour: 'hour',
  minute: 'minute',
  second: 'second',
};

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    if (formatterCache.size >= FORMATTER_CACHE_MAX) formatterCache.clear();
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function localParts(time: number, timeZone: string): LocalParts {
  const parts: LocalParts = { year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
  for (const part of partsFormatter(timeZone).formatToParts(time)) {
    const field = FIELD_OF_PART[part.type];
    if (field) parts[field] = Number(part.value);
  }
  parts.hour %= 24;
  return parts;
}

/** Canonical name of the time zone (e.g. "america/sao_paulo" -> "America/Sao_Paulo"), or null when Intl does not accept it. */
export function canonicalTimeZone(timeZone: string): string | null {
  if (timeZone.length > MAX_TIME_ZONE_LENGTH || !TIME_ZONE_PATTERN.test(timeZone)) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** Whether Intl accepts the time zone (and it looks like an IANA name). */
export function isValidTimeZone(timeZone: string): boolean {
  return canonicalTimeZone(timeZone) !== null;
}

/** Time zone of the process (in Docker, normally UTC). */
export function systemTimeZone(): string {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return timeZone && isValidTimeZone(timeZone) ? timeZone : FALLBACK_TIME_ZONE;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** "YYYY-MM-DD" of the instant `time` in the time zone `timeZone`. */
export function dayKeyOf(time: number, timeZone: string): string {
  const parts = localParts(time, timeZone);
  return `${parts.year}-${twoDigits(parts.month)}-${twoDigits(parts.day)}`;
}

/** Local hour (0-23) of the instant `time` in the time zone `timeZone`. */
export function localHourOf(time: number, timeZone: string): number {
  return localParts(time, timeZone).hour;
}

function isPlausibleDate(year: number, month: number, day: number): boolean {
  return year >= FIRST_DAY_YEAR && month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

function existsInCalendar(year: number, month: number, day: number): boolean {
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

/** Strictly validates "YYYY-MM-DD" (exact format and a date that exists in the calendar). */
export function parseDayKey(key: string): { y: number; m: number; d: number } | null {
  const match = DAY_KEY_PATTERN.exec(key);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isPlausibleDate(year, month, day) || !existsInCalendar(year, month, day)) return null;
  return { y: year, m: month, d: day };
}

/** Adds `count` calendar days to "YYYY-MM-DD". */
export function addDays(key: string, count: number): string {
  const parsed = parseDayKey(key);
  if (!parsed) return key;
  const date = new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d + count));
  return `${date.getUTCFullYear()}-${twoDigits(date.getUTCMonth() + 1)}-${twoDigits(date.getUTCDate())}`;
}

/** Difference local - UTC (ms) at the instant `time`. */
function offsetMs(time: number, timeZone: string): number {
  const parts = localParts(time, timeZone);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(time / 1000) * 1000;
}

/** First instant of the day `key` in the time zone `timeZone` (midnight, or the real start on daylight-saving days). */
export function dayStart(key: string, timeZone: string): number {
  const parsed = parseDayKey(key);
  if (!parsed) throw new RangeError(tr('dia inválido: {0}', [key]));
  const guess = Date.UTC(parsed.y, parsed.m - 1, parsed.d);
  let instant = guess - offsetMs(guess, timeZone);
  instant = guess - offsetMs(instant, timeZone);
  // Nonexistent midnight (daylight saving starting at 0h): walk to the first instant of the day.
  for (let i = 0; i < DAY_START_MAX_STEPS && dayKeyOf(instant, timeZone) < key; i++) instant += DAY_START_STEP_MS;
  for (let i = 0; i < DAY_START_MAX_STEPS && dayKeyOf(instant - DAY_START_STEP_MS, timeZone) === key; i++) instant -= DAY_START_STEP_MS;
  return instant;
}

/** The first instant of the day `key` and of the next day, in the time zone `timeZone`. */
export function dayRange(key: string, timeZone: string): { start: number; end: number } {
  return { start: dayStart(key, timeZone), end: dayStart(addDays(key, 1), timeZone) };
}

/** Whether the 1-hour bucket starting at `bucketStart` belongs to the day [start, end) (judged by mid-hour: half-hour zones). */
export function hourInRange(bucketStart: number, start: number, end: number): boolean {
  const middle = bucketStart + HOUR_MS / 2;
  return middle >= start && middle < end;
}
