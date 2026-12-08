import type { AccountMeta, HourBucket, StatsDayFile, StatsHourFile, StatsPart, WaitRecord } from './stats-day-data.type';
import { totalMs, zeroCounts, zeroMs } from './stats-numbers.util';

/** An empty hour bucket starting at `start`. */
export function newBucket(start: number): HourBucket {
  return { t: start, ms: zeroMs(), waitWallMs: 0, counts: zeroCounts(), rooms: new Map(), accounts: new Map(), agents: new Map() };
}

/** The part of `map` for `key`, created empty when missing. */
export function partOf(map: Map<string, StatsPart>, key: string): StatsPart {
  let part = map.get(key);
  if (!part) map.set(key, (part = { ms: zeroMs(), counts: zeroCounts() }));
  return part;
}

function bucketHasData(bucket: HourBucket): boolean {
  const { counts } = bucket;
  return totalMs(bucket.ms) > 0 || counts.prompts > 0 || counts.toolCalls > 0 || counts.tokensIn > 0 || counts.tokensOut > 0;
}

function partsToFile(parts: Map<string, StatsPart>): Array<[string, StatsPart]> {
  return [...parts].map(([key, part]) => [key, { ms: { ...part.ms }, counts: { ...part.counts } }]);
}

function bucketToFile(bucket: HourBucket): StatsHourFile {
  return {
    t: bucket.t,
    ms: { ...bucket.ms },
    waitWallMs: bucket.waitWallMs,
    counts: { ...bucket.counts },
    rooms: partsToFile(bucket.rooms),
    accounts: partsToFile(bucket.accounts),
    agents: [...bucket.agents].map(([key, [room, account]]) => [key, room, account]),
  };
}

/** The data of one file day (the day in the server time zone): hour buckets, names and waits. */
export class DayData {
  readonly hours = new Map<number, HourBucket>();
  /** Room -> displayed name. */
  readonly rooms = new Map<string, string>();
  readonly accounts = new Map<string, AccountMeta>();
  waits: WaitRecord[] = [];
  /** Changed since the last save. */
  dirty = false;
  updatedAt = 0;

  constructor(readonly key: string) {}

  /** The bucket of the hour starting at `start`, created when missing. */
  hour(start: number): HourBucket {
    let bucket = this.hours.get(start);
    if (!bucket) this.hours.set(start, (bucket = newBucket(start)));
    return bucket;
  }

  /** Hours with some data (for the day index). */
  hoursWithData(): number[] {
    return [...this.hours.values()].filter(bucketHasData).map((bucket) => bucket.t);
  }

  /** The day in the format the storage exchanges (plain lists, copies of every number). */
  toFile(): StatsDayFile {
    return {
      version: 1,
      day: this.key,
      updatedAt: this.updatedAt,
      hours: [...this.hours.values()].sort((left, right) => left.t - right.t).map(bucketToFile),
      rooms: [...this.rooms],
      accounts: [...this.accounts].map(([id, meta]) => [id, { ...meta }]),
      waits: this.waits.map((wait) => ({ ...wait })),
    };
  }
}
