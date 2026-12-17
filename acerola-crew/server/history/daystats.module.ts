// "Where my day went": samples the office every second, accumulates the stats (shared/daystats.ts) and persists them,
// one day at a time (the day in the server's time zone), through a DayStatsStorage (Postgres: history.day_stats*),
// every 30 s and on shutdown. On boot it reloads the stored days (the day survives restarts), deletes the ones older
// than 30 days and builds an index of the hours with data. A write error only becomes a log warning: the server never
// goes down because of it.
//
// Demo agents (prefix "demo:") never enter the real data: with the demo on they feed a separate bucket, only in
// memory, seeded with a fictitious history (shared/demo/daystats.ts) for the panel and the screenshots.
import type { AgentInfo, OfficeSnapshot } from '../../shared/types.type';
import {
  addDays,
  dayKeyOf,
  daysFromHours,
  DayData,
  fileDaysForQuery,
  parseDayFile,
  queryDay,
  RETENTION_DAYS,
  StatsBook,
  StatsTracker,
  systemTimeZone,
  type DayStatsResponse,
  type StatsDayFile,
  type StatsDaysResponse,
  type StatsSource,
  type StatsView,
} from '../../shared/daystats.module';
import { seedDemoHistory } from '../../shared/demo/daystats.util';
import { errMsg, log } from '../log.module';

/** Prefix of the ids of the demo mode agents on the server (see Office.setDemo). */
export const DEMO_ID_PREFIX = 'demo:';

/** Where the days live between runs. A day is stored whole: saving replaces whatever was stored for it. */
export interface DayStatsStorage {
  /** Every stored day. */
  loadAll(): Promise<StatsDayFile[]>;
  saveDay(day: StatsDayFile): Promise<void>;
  /** Deletes the days before `key` (YYYY-MM-DD). */
  deleteBefore(key: string): Promise<void>;
}

/** Storage that lives only in this process (tests). It goes through the file format, so it also proves (de)serialization. */
export class MemoryDayStatsStorage implements DayStatsStorage {
  readonly days = new Map<string, string>();

  async loadAll(): Promise<StatsDayFile[]> {
    return [...this.days.values()].map((json) => JSON.parse(json) as StatsDayFile);
  }

  async saveDay(day: StatsDayFile): Promise<void> {
    this.days.set(day.day, JSON.stringify(day));
  }

  async deleteBefore(key: string): Promise<void> {
    for (const k of [...this.days.keys()]) if (k < key) this.days.delete(k);
  }
}

/** Dependencies of DayStatsService: where the days are kept, the office snapshot and the clock. */
export interface DayStatsDeps {
  /** Where the days are kept; null = memory only. */
  storage: DayStatsStorage | null;
  /** Current state of the office (real and demo agents, rooms and accounts). */
  snapshot: () => Pick<OfficeSnapshot, 'agents' | 'rooms' | 'accounts' | 'meta'>;
  now?: () => number;
  /** Time zone of the stored days and of the day rollover (default: the process's; in Docker, UTC). */
  tz?: string;
  sampleMs?: number;
  flushMs?: number;
}

/** Samples the office, keeps the day statistics and saves them through the storage. */
export class DayStatsService {
  readonly tz: string;
  private readonly now: () => number;
  private readonly startedAt: number;
  private readonly book: StatsBook;
  private readonly tracker: StatsTracker;
  private demo: { book: StatsBook; tracker: StatsTracker } | null = null;
  /** Hours with data of each stored day (to list the days without opening them all). */
  private readonly index = new Map<string, number[]>();
  /** The stored days, read at boot: the query of a day the book already let go reads from here. */
  private readonly archive = new Map<string, DayData>();
  /** One storage operation at a time, in the order they were asked for. */
  private queue: Promise<void> = Promise.resolve();
  private sampleTimer: ReturnType<typeof setInterval> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private retentionDay = '';

  constructor(private readonly deps: DayStatsDeps) {
    this.now = deps.now ?? Date.now;
    this.tz = deps.tz ?? systemTimeZone();
    this.startedAt = this.now();
    this.book = new StatsBook(
      (time) => dayKeyOf(time, this.tz),
      (key) => this.archive.get(key) ?? null,
    );
    this.tracker = new StatsTracker(this.book, { startedAt: this.startedAt });
  }

  /** Boot: reads the stored days, deletes what passed the retention and loads yesterday and today into the book. */
  async load(): Promise<void> {
    const today = this.today();
    await this.loadArchive();
    this.cleanup(today);
    for (const [key, dayData] of this.archive) this.index.set(key, dayData.hoursWithData());
    this.book.day(addDays(today, -1));
    this.book.day(today);
  }

  /** Reads the stored days into the archive; a read error only becomes a warning (the day starts empty). */
  private async loadArchive(): Promise<void> {
    const storage = this.deps.storage;
    if (!storage) return;
    try {
      for (const file of await storage.loadAll()) this.archiveDay(file);
    } catch (err) {
      log.warnOnce('stats-read', `could not read the stored stats (${errMsg(err)}); starting empty.`);
    }
  }

  /** Puts a stored day in the archive; a file that cannot be read means the day starts over. */
  private archiveDay(file: StatsDayFile): void {
    const dayData = parseDayFile(file, file.day);
    if (dayData) this.archive.set(dayData.key, dayData);
    else log.warnOnce(`stats-corrupt:${file.day}`, `the stored stats of ${file.day} cannot be read; the day starts over.`);
  }

  start(): void {
    this.sampleTimer = setInterval(() => this.safely('sample', () => this.sample()), this.deps.sampleMs ?? 1_000);
    this.flushTimer = setInterval(() => this.safely('flush', () => void this.flush()), this.deps.flushMs ?? 30_000);
    this.sampleTimer.unref?.();
    this.flushTimer.unref?.();
  }

  /** Stops the clocks, takes the last sample and saves (wait before closing the database). */
  async stop(): Promise<void> {
    if (this.sampleTimer) clearInterval(this.sampleTimer);
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.sampleTimer = null;
    this.flushTimer = null;
    this.safely('sample', () => this.sample());
    await this.flush();
  }

  /** One sample of the office (the clock calls it every second). */
  sample(now = this.now()): void {
    const snap = this.deps.snapshot();
    const realAgents: AgentInfo[] = [];
    const demoAgents: AgentInfo[] = [];
    // Demo = id and account with the simulator's prefix (an account folder named "demo" does not become demo).
    for (const agent of snap.agents)
      (agent.id.startsWith(DEMO_ID_PREFIX) && agent.account.startsWith(DEMO_ID_PREFIX) ? demoAgents : realAgents).push(agent);
    const real: StatsView = { agents: realAgents, rooms: snap.rooms, accounts: snap.accounts };
    const demo: StatsView = { agents: demoAgents, rooms: snap.rooms, accounts: snap.accounts };
    this.tracker.observe(real, now);
    if (snap.meta.demo) {
      if (!this.demo) {
        const book = new StatsBook((time) => dayKeyOf(time, this.tz));
        seedDemoHistory(
          book,
          { ...demo, accounts: snap.accounts.filter((account) => account.id.startsWith(DEMO_ID_PREFIX)) },
          now,
          this.tz,
        );
        this.demo = { book, tracker: new StatsTracker(book, { startedAt: now }) };
      }
      this.demo.tracker.observe(demo, now);
    } else {
      this.demo = null;
    }
  }

  /**
   * Saves the days that changed, applies the retention on the day rollover and frees the old days from memory. Resolves when
   * everything asked for so far has finished (a day that failed to save becomes "dirty" again and goes again in the next cycle).
   */
  flush(): Promise<void> {
    const today = this.today();
    if (today !== this.retentionDay) this.cleanup(today);
    for (const dayData of this.book.list()) {
      if (!dayData.dirty) continue;
      // The copy leaves now: what changes while it is written goes in the next cycle.
      const file = dayData.toFile();
      dayData.dirty = false;
      this.index.set(dayData.key, dayData.hoursWithData());
      this.archive.set(dayData.key, dayData);
      this.enqueue('stats-write', async (storage) => {
        try {
          await storage.saveDay(file);
          log.clearOnce('stats-write');
        } catch (err) {
          dayData.dirty = true;
          log.warnOnce('stats-write', `could not save the stats of ${dayData.key} (${errMsg(err)}); they stay in memory and are retried.`);
        }
      });
    }
    // Without storage, nothing is taken out of memory (what stayed dirty stays there).
    if (this.deps.storage) this.book.evictBefore(addDays(today, -1));
    this.demo?.book.evictBefore(addDays(today, -1));
    return this.queue;
  }

  isDemo(): boolean {
    return this.demo !== null;
  }

  /** Today in the `tz` time zone. */
  today(timeZone = this.tz): string {
    return dayKeyOf(this.now(), timeZone);
  }

  /** Days with data (in the `tz` time zone), from the most recent to the oldest, within the retention. */
  days(timeZone: string): StatsDaysResponse {
    const today = this.today(timeZone);
    const oldest = addDays(today, -RETENTION_DAYS);
    const real = new Set<string>();
    for (const [key, hours] of this.index)
      if (!this.book.peek(key)) for (const dayName of daysFromHours(hours, timeZone)) real.add(dayName);
    for (const dayData of this.book.list()) for (const k of daysFromHours(dayData.hoursWithData(), timeZone)) real.add(k);
    real.add(today);
    const list = (set: Set<string>) =>
      [...set]
        .filter((entry) => entry >= oldest && entry <= today)
        .sort()
        .reverse();
    const out: StatsDaysResponse = { tz: timeZone, today, days: list(real), demoAvailable: this.demo !== null };
    if (this.demo) {
      const demoDays = new Set([today]);
      for (const dayData of this.demo.book.list()) for (const k of daysFromHours(dayData.hoursWithData(), timeZone)) demoDays.add(k);
      out.demoDays = list(demoDays);
    }
    return out;
  }

  /**
   * Statistics of the day `day` (`timeZone` time zone). `source` absent: the demo when it is on and the day is today,
   * otherwise the real data. null = there is no data for that day (or the demo asked for is off).
   */
  day(day: string, timeZone: string, source?: StatsSource): DayStatsResponse | null {
    const now = this.now();
    const today = this.today(timeZone);
    const src: StatsSource = source ?? (this.demo && day === today ? 'demo' : 'real');
    if (src === 'demo' && !this.demo) return null;
    if (day !== today && !this.knownDays(src, timeZone).includes(day)) return null;
    const datas = this.dayDatas(src, day, timeZone);
    return { source: src, demoAvailable: this.demo !== null, today, serverTime: now, stats: queryDay(datas, day, timeZone, now) };
  }

  /** The days with data of the source (in the `timeZone` time zone). */
  private knownDays(src: StatsSource, timeZone: string): string[] {
    return src === 'demo' ? (this.days(timeZone).demoDays ?? []) : this.days(timeZone).days;
  }

  /** The data of the stored days that a query for `day` in `timeZone` reads, from the book of the source. */
  private dayDatas(src: StatsSource, day: string, timeZone: string): DayData[] {
    const book = src === 'demo' ? this.demo!.book : this.book;
    const datas: DayData[] = [];
    for (const key of fileDaysForQuery(day, timeZone, this.tz)) {
      const dayData = book.peek(key) ?? (src === 'real' && this.index.has(key) ? this.archive.get(key) : null);
      if (dayData) datas.push(dayData);
    }
    return datas;
  }

  // ---------------------------------------------------------------- storage

  /** Asks the storage for an operation, after the previous ones; without storage it does nothing. */
  private enqueue(what: string, operation: (storage: DayStatsStorage) => Promise<void>): void {
    const storage = this.deps.storage;
    if (!storage) return;
    this.queue = this.queue
      .then(() => operation(storage))
      .catch((err) => log.warnOnce(`${what}-fail`, `stats storage failed (${errMsg(err)}).`));
  }

  /** Forgets (and asks to delete) the days older than RETENTION_DAYS days. */
  private cleanup(today: string): void {
    this.retentionDay = today;
    const oldest = addDays(today, -RETENTION_DAYS);
    for (const key of [...this.archive.keys()]) if (key < oldest) this.archive.delete(key);
    for (const key of [...this.index.keys()]) if (key < oldest) this.index.delete(key);
    this.enqueue('stats-rm', (storage) => storage.deleteBefore(oldest));
  }

  private safely(what: string, action: () => void): void {
    try {
      action();
      log.clearOnce(`stats-${what}-fail`);
    } catch (err) {
      log.warnOnce(`stats-${what}-fail`, `stats ${what} failed: ${errMsg(err)}`);
    }
  }
}
