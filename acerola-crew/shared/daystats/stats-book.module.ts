import { DayData, partOf } from './stats-day-data.module';
import type { AgentRef, HourBucket, WaitRecord } from './stats-day-data.type';
import type { CountKey, TimedStatus } from './stats-keys.data';
import { MAX_WAITS_PER_DAY } from './stats-limits.config';
import { forEachHour, hourStart } from './stats-numbers.util';

/** One hour bucket together with the file day that owns it. */
interface HourSlot {
  day: DayData;
  bucket: HourBucket;
}

/** Time added to one hour bucket. */
export interface HourAmount {
  /** Start of the hour (epoch ms, aligned in UTC). */
  hour: number;
  ms: number;
  /** Instant to record as the last update of the day (defaults to `hour`). */
  at?: number;
}

const waitDuration = (wait: WaitRecord): number => wait.end - wait.start;

/** Index of the shortest wait among those `isCandidate` accepts (the first one on a tie), or -1 when none qualifies. */
function indexOfShortestWait(waits: readonly WaitRecord[], isCandidate: (wait: WaitRecord) => boolean): number {
  let shortest = -1;
  waits.forEach((wait, index) => {
    if (!isCandidate(wait)) return;
    if (shortest < 0 || waitDuration(wait) < waitDuration(waits[shortest])) shortest = index;
  });
  return shortest;
}

/** Keeps the waits of a day within MAX_WAITS_PER_DAY: the shortest closed wait leaves (a new open one stays if it can). */
function dropShortestWait(waits: WaitRecord[], incoming: WaitRecord): void {
  const closed = indexOfShortestWait(waits, (wait) => !wait.open && wait !== incoming);
  // Nothing closed to drop (all still open): the shortest of all leaves, so the limit always holds.
  const victim = closed >= 0 ? closed : indexOfShortestWait(waits, () => true);
  waits.splice(victim, 1);
}

/**
 * The file days in memory. `fileDayOf` says which file day an hour belongs to (server time zone); `loader` (optional)
 * brings from disk a day that is not in memory yet.
 */
export class StatsBook {
  private readonly days = new Map<string, DayData>();
  private readonly slotByHour = new Map<number, HourSlot>();

  constructor(
    readonly fileDayOf: (time: number) => string,
    private readonly loader?: (key: string) => DayData | null,
  ) {}

  /** File day `key`: the one in memory, the one on disk (the first time) or a new one. */
  day(key: string): DayData {
    let data = this.days.get(key);
    if (!data) {
      data = this.loader?.(key) ?? new DayData(key);
      this.days.set(key, data);
      for (const bucket of data.hours.values()) this.slotByHour.set(bucket.t, { day: data, bucket });
    }
    return data;
  }

  /** File day `key` only if it is already in memory. */
  peek(key: string): DayData | undefined {
    return this.days.get(key);
  }

  /** Every file day in memory. */
  list(): DayData[] {
    return [...this.days.values()];
  }

  /** Drops from memory the days before `key` that were already saved. */
  evictBefore(key: string): void {
    for (const [dayKey, data] of this.days) {
      if (dayKey >= key || data.dirty) continue;
      this.days.delete(dayKey);
      for (const hour of data.hours.keys()) this.slotByHour.delete(hour);
    }
  }

  private slot(time: number): HourSlot {
    const hour = hourStart(time);
    let slot = this.slotByHour.get(hour);
    if (!slot) {
      const day = this.day(this.fileDayOf(hour));
      slot = { day, bucket: day.hour(hour) };
      this.slotByHour.set(hour, slot);
    }
    return slot;
  }

  private touch(day: DayData, instant: number): void {
    day.dirty = true;
    if (instant > day.updatedAt) day.updatedAt = instant;
  }

  private note(day: DayData, ref: AgentRef): void {
    if (ref.roomName && day.rooms.get(ref.room) !== ref.roomName) day.rooms.set(ref.room, ref.roomName);
    const meta = ref.accountMeta;
    const current = day.accounts.get(ref.account);
    if (meta && (!current || current.name !== meta.name || current.short !== meta.short || current.color !== meta.color)) {
      day.accounts.set(ref.account, { ...meta });
    }
  }

  /** Adds `ms` of `status` to the hour that starts at `hour` (not split: the demo uses it to build whole hours). */
  addMsAt(ref: AgentRef, status: TimedStatus, amount: HourAmount): void {
    const { hour, ms: durationMs, at: instant = hour } = amount;
    if (!(durationMs > 0)) return;
    const { day, bucket } = this.slot(hour);
    bucket.ms[status] += durationMs;
    partOf(bucket.rooms, ref.room).ms[status] += durationMs;
    partOf(bucket.accounts, ref.account).ms[status] += durationMs;
    if (!bucket.agents.has(ref.key)) bucket.agents.set(ref.key, [ref.room, ref.account]);
    this.note(day, ref);
    this.touch(day, instant);
  }

  /** Records the presence of the agent in the hour of `instant` (sessions and subagents of the day), without time. */
  markPresent(ref: AgentRef, instant: number): void {
    const { day, bucket } = this.slot(instant);
    if (bucket.agents.has(ref.key)) return;
    bucket.agents.set(ref.key, [ref.room, ref.account]);
    this.note(day, ref);
    this.touch(day, instant);
  }

  /** Adds the interval [from, end) to `status`, split by hours. */
  addTime(ref: AgentRef, status: TimedStatus, from: number, end: number): void {
    forEachHour(from, end, (hour, durationMs) => this.addMsAt(ref, status, { hour, ms: durationMs, at: end }));
  }

  /** Adds `amount` to the counter `key` in the hour of `instant`. */
  addCount(ref: AgentRef, key: CountKey, amount: number, instant: number): void {
    if (!(amount > 0)) return;
    const { day, bucket } = this.slot(instant);
    bucket.counts[key] += amount;
    partOf(bucket.rooms, ref.room).counts[key] += amount;
    partOf(bucket.accounts, ref.account).counts[key] += amount;
    this.note(day, ref);
    this.touch(day, instant);
  }

  /** Adds wall-clock time with someone waiting to the hour that starts at `hour`. */
  addWaitWallAt(hour: number, durationMs: number, instant = hour): void {
    if (!(durationMs > 0)) return;
    const { day, bucket } = this.slot(hour);
    bucket.waitWallMs += durationMs;
    this.touch(day, instant);
  }

  /** Adds the interval [from, end) of wall-clock time with someone waiting, split by hours. */
  addWaitWall(from: number, end: number): void {
    forEachHour(from, end, (hour, durationMs) => this.addWaitWallAt(hour, durationMs, end));
  }

  /** Stores a wait episode in the day where it began. */
  addWait(record: WaitRecord): void {
    const { day } = this.slot(record.start);
    day.waits.push(record);
    if (day.waits.length > MAX_WAITS_PER_DAY) dropShortestWait(day.waits, record);
    this.touch(day, record.end);
  }

  /** Marks the day of the wait as changed (its end moved). */
  touchWait(record: WaitRecord): void {
    this.touch(this.slot(record.start).day, record.end);
  }

  /** Removes a wait episode from the day where it began. */
  removeWait(record: WaitRecord): void {
    const { day } = this.slot(record.start);
    const index = day.waits.indexOf(record);
    if (index >= 0) {
      day.waits.splice(index, 1);
      this.touch(day, record.end);
    }
  }

  /** Open wait of `agentId` that came from before a restart (it ended after `since`). */
  findOpenWait(agentId: string, since: number): WaitRecord | undefined {
    for (const data of this.days.values()) {
      for (let i = data.waits.length - 1; i >= 0; i--) {
        const wait = data.waits[i];
        if (wait.open && wait.agentId === agentId && wait.end >= since) return wait;
      }
    }
    return undefined;
  }
}
