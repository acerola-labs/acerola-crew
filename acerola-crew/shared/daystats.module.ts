// "Where did my day go": statistics of the day (time per status, counts, tokens, cost and waits).
// Pure code (no Node, no DOM): the server accumulates and persists (server/history/daystats.ts) and the browser reuses the same
// logic in ?mock=1 (ui/daystats.ts). The protocol of GET /api/stats also lives here.
//
// How it accumulates: on each sample (~1 s) the tracker (StatsTracker) looks at the agents of the office and integrates, per
// agent, the time since the previous sample into the status the agent was in, splitting the interval at `statusSince` when the
// status changed in the middle. The time falls into 1-hour buckets aligned in UTC (absolute instants), kept per "file day" (the
// day in the server time zone). The day the panel shows is only assembled at query time (queryDay), in the time zone of whoever
// asks: Docker runs in UTC and the browser in the user time zone, and both agree on where the day starts and ends.
//
// This file is a thin facade: the code is split by responsibility in ./daystats/.
export { COUNT_KEYS, TIMED_STATUSES } from './daystats/stats/keys.data';
export type { CountKey, StatsCounts, StatusMs, TimedStatus } from './daystats/stats/keys.data';
export {
  BOOT_SETTLE_MS,
  HOUR_MS,
  KEEP_GONE_MS,
  MAX_GAP_MS,
  MAX_WAITS_PER_DAY,
  MIN_WAIT_MS,
  RETENTION_DAYS,
  SETTLE_MS,
  TOP_WAITS,
} from './daystats/stats/limits.config';
export type {
  AccountDayStats,
  DayStats,
  DayStatsResponse,
  HourDayStats,
  RoomDayStats,
  StatsDaysResponse,
  StatsSource,
  StatsTotals,
  WaitDayStats,
} from './daystats/stats/protocol.type';
export { forEachHour, hourStart, isTimedStatus, mergeIntervals, totalMs, zeroCounts, zeroMs } from './daystats/stats/numbers.util';
export {
  addDays,
  canonicalTimeZone,
  dayKeyOf,
  dayRange,
  dayStart,
  isValidTimeZone,
  localHourOf,
  parseDayKey,
  systemTimeZone,
} from './daystats/stats/timezone.util';
export type {
  AccountMeta,
  AgentRef,
  HourBucket,
  StatsDayFile,
  StatsPart,
  StatsView,
  TrackerOptions,
  WaitRecord,
} from './daystats/stats/part-day-data.type';
export { DayData } from './daystats/stats/part-day-data.module';
export { parseDayFile } from './daystats/stats/part-day-file.module';
export { StatsBook } from './daystats/stats/book.module';
export { daysFromHours, fileDaysCovering, fileDaysForQuery, queryDay } from './daystats/stats/query.module';
export { StatsTracker } from './daystats/stats/tracker.module';
