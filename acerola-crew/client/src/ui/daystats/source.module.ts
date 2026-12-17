// "Meu dia": where the numbers come from. The server over HTTP, or (with ?mock=1) the same tracker that runs on the server,
// fed here in the browser by the simulator snapshots.
import {
  dayKeyOf,
  daysFromHours,
  queryDay,
  StatsBook,
  StatsTracker,
  systemTimeZone,
  type DayStatsResponse,
  type StatsDaysResponse,
  type StatsSource,
} from '../../../../shared/daystats.module';
import { seedDemoHistory } from '../../../../shared/demo/daystats.util';
import { tr } from '../../../../shared/i18n.module';
import type { OfficeStore } from '../../net/store/store.component';
import { daysUrl, statsUrl } from './model.module';

/** Where the numbers come from: the server or, in ?mock=1, the local accumulator. */
export interface DaySource {
  days(timeZone: string): Promise<StatsDaysResponse>;
  day(day: string, timeZone: string, source?: StatsSource): Promise<DayStatsResponse>;
}

/** Minimum time between two snapshots that feed the local accumulator. */
const LOCAL_SAMPLE_MS = 1_000;

/** GETs a JSON body; a failed reply becomes an Error carrying the server message. */
async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error ?? tr('erro {0}', [response.status]));
  return body;
}

/** The server source (GET /api/stats). */
const httpSource: DaySource = {
  days: (timeZone) => getJson<StatsDaysResponse>(daysUrl(timeZone)),
  day: (day, timeZone, source) => getJson<DayStatsResponse>(statsUrl(day, timeZone, source)),
};

/**
 * ?mock=1: the same tracker as the server over the simulator snapshots, with the demo's made-up history.
 * It starts counting when the page opens (not when the panel opens).
 */
class LocalSource implements DaySource {
  private readonly timeZone = systemTimeZone();
  private readonly book = new StatsBook((time) => dayKeyOf(time, this.timeZone));
  private readonly tracker = new StatsTracker(this.book, { startedAt: Date.now() });
  private seeded = false;
  private lastSampleAt = 0;

  constructor(store: OfficeStore) {
    store.on('snapshot', (snapshot) => {
      const now = Date.now();
      if (now - this.lastSampleAt < LOCAL_SAMPLE_MS) return;
      this.lastSampleAt = now;
      if (!this.seeded) {
        seedDemoHistory(this.book, snapshot, now, this.timeZone);
        this.seeded = true;
      }
      this.tracker.observe(snapshot, now);
    });
  }

  async days(timeZone: string): Promise<StatsDaysResponse> {
    const today = dayKeyOf(Date.now(), timeZone);
    const days = new Set([today]);
    for (const dayStats of this.book.list()) for (const key of daysFromHours(dayStats.hoursWithData(), timeZone)) days.add(key);
    return { tz: timeZone, today, days: [...days].sort().reverse(), demoAvailable: false };
  }

  async day(day: string, timeZone: string): Promise<DayStatsResponse> {
    const now = Date.now();
    return {
      source: 'demo',
      demoAvailable: false,
      today: dayKeyOf(now, timeZone),
      serverTime: now,
      stats: queryDay(this.book.list(), day, timeZone, now),
    };
  }
}

/** The source for this page: the local accumulator in ?mock=1, the server otherwise. */
export function createDaySource(store: OfficeStore): DaySource {
  return store.mock ? new LocalSource(store) : httpSource;
}
