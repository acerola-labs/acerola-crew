import { addWaitsTo, aggregateHours, aggregateOf, finishAggregate, type Aggregate } from './stats-aggregate.module';
import type { DayData } from './stats-day-data.module';
import type { AccountMeta, HourBucket, WaitRecord } from './stats-day-data.type';
import {
  DAY_MS,
  DEFAULT_ACCOUNT_COLOR,
  DEFAULT_ACCOUNT_SHORT,
  HOUR_MS,
  MIN_WAIT_MS,
  ONGOING_WAIT_MS,
  TOP_WAITS,
} from './stats-limits.config';
import { hourStart, roundMs, totalMs, zeroMs } from './stats-numbers.util';
import { pathBasename } from './stats-path.util';
import type { AccountDayStats, DayStats, HourDayStats, RoomDayStats, WaitDayStats } from './stats-protocol.type';
import { dayKeyOf, dayRange, hourInRange, localHourOf } from './stats-timezone.util';

/** Names and hours gathered from the file days that cover the queried day. */
interface DayCollection {
  roomNames: Map<string, string>;
  accountMeta: Map<string, AccountMeta>;
  hours: Map<number, HourBucket>;
}

/** The first instant of the queried day and of the next one. */
interface DayWindow {
  start: number;
  end: number;
}

function collectDays(sortedDays: readonly DayData[], window: DayWindow): DayCollection {
  const collection: DayCollection = { roomNames: new Map(), accountMeta: new Map(), hours: new Map() };
  for (const day of sortedDays) {
    for (const [id, name] of day.rooms) collection.roomNames.set(id, name);
    for (const [id, meta] of day.accounts) collection.accountMeta.set(id, meta);
    for (const [time, bucket] of day.hours) if (hourInRange(time, window.start, window.end)) collection.hours.set(time, bucket);
  }
  return collection;
}

/** The latest `updatedAt` among the file days that own one of the buckets. */
function latestUpdate(sortedDays: readonly DayData[], hours: ReadonlyMap<number, HourBucket>): number {
  let updatedAt = 0;
  for (const bucket of hours.values()) {
    for (const day of sortedDays) if (day.hours.get(bucket.t) === bucket && day.updatedAt > updatedAt) updatedAt = day.updatedAt;
  }
  return updatedAt;
}

/** Waits that touch the day (one crossing midnight appears in both days, with its whole duration). */
function waitsTouching(sortedDays: readonly DayData[], window: DayWindow): WaitRecord[] {
  const seen = new Set<string>();
  const waits: WaitRecord[] = [];
  for (const day of sortedDays) {
    for (const wait of day.waits) {
      if (wait.end <= window.start || wait.start >= window.end || wait.end - wait.start < MIN_WAIT_MS) continue;
      const key = `${wait.agentId}|${wait.start}`;
      if (seen.has(key)) continue;
      seen.add(key);
      waits.push(wait);
    }
  }
  return waits;
}

function buildHourList(collection: DayCollection, window: DayWindow, timeZone: string): HourDayStats[] {
  const list: HourDayStats[] = [];
  for (let bucketStart = hourStart(window.start); bucketStart < window.end; bucketStart += HOUR_MS) {
    if (!hourInRange(bucketStart, window.start, window.end)) continue;
    list.push({
      t: bucketStart,
      hour: localHourOf(Math.max(bucketStart, window.start), timeZone),
      ms: roundMs(collection.hours.get(bucketStart)?.ms ?? zeroMs()),
    });
  }
  return list;
}

function buildRoomList(rooms: Map<string, Aggregate>, nameOf: (id: string) => string): RoomDayStats[] {
  return [...rooms]
    .map(([id, aggregate]) => ({ id, name: nameOf(id), ...finishAggregate(aggregate) }))
    .sort(
      (left, right) => right.ms.waiting - left.ms.waiting || totalMs(right.ms) - totalMs(left.ms) || left.name.localeCompare(right.name),
    );
}

function buildAccountList(accounts: Map<string, Aggregate>, accountMeta: Map<string, AccountMeta>): AccountDayStats[] {
  return [...accounts]
    .map(([id, aggregate]) => {
      const meta = accountMeta.get(id);
      return {
        id,
        name: meta?.name ?? id,
        short: meta?.short ?? DEFAULT_ACCOUNT_SHORT,
        color: meta?.color ?? DEFAULT_ACCOUNT_COLOR,
        ...finishAggregate(aggregate),
      };
    })
    .sort(
      (left, right) => right.ms.working - left.ms.working || totalMs(right.ms) - totalMs(left.ms) || left.name.localeCompare(right.name),
    );
}

/** Longest waits first (a tie goes to the one that began first). */
function longestWaits(waits: readonly WaitRecord[], limit: number): WaitRecord[] {
  return [...waits].sort((left, right) => right.end - right.start - (left.end - left.start) || left.start - right.start).slice(0, limit);
}

function toWaitDayStats(wait: WaitRecord, roomName: string, now: number): WaitDayStats {
  const item: WaitDayStats = {
    agentId: wait.agentId,
    agentName: wait.agentName,
    roomId: wait.roomId,
    roomName,
    account: wait.account,
    start: wait.start,
    end: wait.end,
    ms: wait.end - wait.start,
  };
  if (wait.reason) item.reason = wait.reason;
  if (wait.open && now - wait.end < ONGOING_WAIT_MS) item.ongoing = true;
  return item;
}

/**
 * Builds the day `dayKey` (in the time zone `timeZone`) from the file days that cover it (also pass the previous one,
 * for the waits that began yesterday and carried over into today).
 */
// quality-allow: public signature used by the server and the client (outside this module)
export function queryDay(
  datas: readonly DayData[],
  dayKey: string,
  timeZone: string,
  now: number,
  options: { top?: number } = {},
): DayStats {
  const window = dayRange(dayKey, timeZone);
  const sortedDays = [...datas].sort((left, right) => left.key.localeCompare(right.key));
  const collection = collectDays(sortedDays, window);
  const aggregation = aggregateHours(collection.hours.values());
  const updatedAt = latestUpdate(sortedDays, collection.hours);
  const waits = waitsTouching(sortedDays, window);
  addWaitsTo(aggregation, waits);

  const nameOf = (id: string) => collection.roomNames.get(id) ?? pathBasename(id);
  const result: DayStats = {
    day: dayKey,
    tz: timeZone,
    start: window.start,
    end: window.end,
    totals: { ...finishAggregate(aggregation.total), waitWallMs: Math.round(aggregation.waitWallMs) },
    rooms: buildRoomList(aggregation.rooms, nameOf),
    accounts: buildAccountList(aggregation.accounts, collection.accountMeta),
    hours: buildHourList(collection, window, timeZone),
    waits: longestWaits(waits, options.top ?? TOP_WAITS).map((wait) => toWaitDayStats(wait, nameOf(wait.roomId), now)),
  };
  if (updatedAt) result.updatedAt = updatedAt;
  return result;
}

/** Days (in the time zone `timeZone`) with some data, from the hours with data of each file day. */
export function daysFromHours(hours: Iterable<number>, timeZone: string): Set<string> {
  const days = new Set<string>();
  for (const hour of hours) days.add(dayKeyOf(hour + HOUR_MS / 2, timeZone));
  return days;
}

/** File days (time zone `fileTimeZone`) that cover [from, end). */
export function fileDaysCovering(from: number, end: number, fileTimeZone: string): string[] {
  const days = new Set<string>();
  for (let time = from; time < end; time += 6 * HOUR_MS) days.add(dayKeyOf(time, fileTimeZone));
  days.add(dayKeyOf(Math.max(from, end - 1), fileTimeZone));
  return [...days].sort();
}

/** For the query of `dayKey`: the file days of the day itself and of the eve (waits that cross midnight). */
export function fileDaysForQuery(dayKey: string, timeZone: string, fileTimeZone: string): string[] {
  const { start, end } = dayRange(dayKey, timeZone);
  return fileDaysCovering(start - DAY_MS, end, fileTimeZone);
}
