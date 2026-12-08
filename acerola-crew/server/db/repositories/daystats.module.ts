// Postgres implementation of the daily statistics store: a day (StatsDayFile, the format the statistics code works with)
// is spread over rows (history.day_stats*) so it can be queried, and put back together when the server starts.
import { asc, lt, sql } from 'drizzle-orm';
import type { AccountMeta, StatsCounts, StatsDayFile, StatsPart, StatusMs, WaitRecord } from '../../../shared/daystats.module';
import type { DayStatsStorage } from '../../history/daystats.module';
import type { Db } from '../client.util';
import { dayStats, dayStatsHours, dayStatsLabels, dayStatsParts, dayStatsPresence, dayStatsWaits } from '../schema/all-tables.module';

/** Rows per INSERT: a day has a few thousand rows at most, and Postgres takes up to 65535 parameters per statement. */
const CHUNK = 500;

async function insertAll<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await insert(rows.slice(i, i + CHUNK));
}

const measuresOf = (p: { ms: StatusMs; counts: StatsCounts }) => ({
  msWaiting: p.ms.waiting,
  msWorking: p.ms.working,
  msIdle: p.ms.idle,
  msShell: p.ms.shell,
  prompts: p.counts.prompts,
  toolCalls: p.counts.toolCalls,
  tasksDone: p.counts.tasksDone,
  tokensIn: p.counts.tokensIn,
  tokensOut: p.counts.tokensOut,
  costUsd: p.counts.costUSD,
});

const partOf = (r: ReturnType<typeof measuresOf>): StatsPart => ({
  ms: { waiting: r.msWaiting, working: r.msWorking, idle: r.msIdle, shell: r.msShell },
  counts: { prompts: r.prompts, toolCalls: r.toolCalls, tasksDone: r.tasksDone, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUSD: r.costUsd },
});

export class PgDayStatsStorage implements DayStatsStorage {
  constructor(private readonly db: Db) {}

  async loadAll(): Promise<StatsDayFile[]> {
    const days = await this.db.select().from(dayStats).orderBy(asc(dayStats.day));
    const out = new Map<string, StatsDayFile>();
    for (const d of days) out.set(d.day, { version: 1, day: d.day, updatedAt: d.updatedAt.getTime(), hours: [], rooms: [], accounts: [], waits: [] });

    // Hours first (every other table hangs from one), keyed by day and start so the parts and the presence find them.
    const hours = new Map<string, StatsDayFile['hours'][number]>();
    for (const r of await this.db.select().from(dayStatsHours).orderBy(asc(dayStatsHours.hourStart))) {
      const file = out.get(r.day);
      if (!file) continue;
      const p = partOf(r);
      const hour: StatsDayFile['hours'][number] = { t: r.hourStart.getTime(), ms: p.ms, waitWallMs: r.waitWallMs, counts: p.counts, rooms: [], accounts: [], agents: [] };
      file.hours.push(hour);
      hours.set(`${r.day}|${hour.t}`, hour);
    }
    for (const r of await this.db.select().from(dayStatsParts)) {
      const hour = hours.get(`${r.day}|${r.hourStart.getTime()}`);
      if (hour) (r.kind === 'room' ? hour.rooms : hour.accounts).push([r.itemKey, partOf(r)]);
    }
    for (const r of await this.db.select().from(dayStatsPresence)) {
      hours.get(`${r.day}|${r.hourStart.getTime()}`)?.agents.push([r.agentKey, r.roomKey, r.accountKey]);
    }
    for (const r of await this.db.select().from(dayStatsLabels)) {
      const file = out.get(r.day);
      if (!file) continue;
      if (r.kind === 'room') file.rooms.push([r.itemKey, r.name]);
      else file.accounts.push([r.itemKey, { name: r.name, short: r.short ?? '?', color: r.color ?? '#8b98b3' } satisfies AccountMeta]);
    }
    for (const r of await this.db.select().from(dayStatsWaits).orderBy(asc(dayStatsWaits.id))) {
      const file = out.get(r.day);
      if (!file) continue;
      const w: WaitRecord = { agentId: r.agentKey, agentName: r.agentName, roomId: r.roomKey, account: r.accountKey, start: r.startedAt.getTime(), end: r.endedAt.getTime() };
      if (r.reason) w.reason = r.reason;
      if (r.isOpen) w.open = true;
      file.waits.push(w);
    }
    return [...out.values()];
  }

  async saveDay(file: StatsDayFile): Promise<void> {
    const day = file.day;
    await this.db.transaction(async (tx) => {
      await tx
        .insert(dayStats)
        .values({ day, updatedAt: new Date(file.updatedAt || Date.now()) })
        .onConflictDoUpdate({ target: dayStats.day, set: { updatedAt: sql`excluded.updated_at` } });
      // The whole day is replaced: deleting the hours also deletes their parts and presence (ON DELETE CASCADE).
      await tx.delete(dayStatsHours).where(sql`${dayStatsHours.day} = ${day}`);
      await tx.delete(dayStatsLabels).where(sql`${dayStatsLabels.day} = ${day}`);
      await tx.delete(dayStatsWaits).where(sql`${dayStatsWaits.day} = ${day}`);

      await insertAll(file.hours, (chunk) =>
        tx.insert(dayStatsHours).values(chunk.map((h) => ({ day, hourStart: new Date(h.t), waitWallMs: h.waitWallMs, ...measuresOf(h) }))),
      );
      const parts = file.hours.flatMap((h) => [
        ...h.rooms.map(([itemKey, p]) => ({ day, hourStart: new Date(h.t), kind: 'room', itemKey, ...measuresOf(p) })),
        ...h.accounts.map(([itemKey, p]) => ({ day, hourStart: new Date(h.t), kind: 'account', itemKey, ...measuresOf(p) })),
      ]);
      await insertAll(parts, (chunk) => tx.insert(dayStatsParts).values(chunk));
      const presence = file.hours.flatMap((h) => h.agents.map(([agentKey, roomKey, accountKey]) => ({ day, hourStart: new Date(h.t), agentKey, roomKey, accountKey })));
      await insertAll(presence, (chunk) => tx.insert(dayStatsPresence).values(chunk));

      const labels = [
        ...file.rooms.map(([itemKey, name]) => ({ day, kind: 'room', itemKey, name, short: null, color: null })),
        ...file.accounts.map(([itemKey, m]) => ({ day, kind: 'account', itemKey, name: m.name, short: m.short, color: m.color })),
      ];
      await insertAll(labels, (chunk) => tx.insert(dayStatsLabels).values(chunk));
      await insertAll(file.waits, (chunk) =>
        tx.insert(dayStatsWaits).values(
          chunk.map((w) => ({
            day,
            agentKey: w.agentId,
            agentName: w.agentName,
            roomKey: w.roomId,
            accountKey: w.account,
            startedAt: new Date(w.start),
            endedAt: new Date(w.end),
            reason: w.reason ?? null,
            isOpen: w.open === true,
          })),
        ),
      );
    });
  }

  async deleteBefore(key: string): Promise<void> {
    await this.db.delete(dayStats).where(lt(dayStats.day, key));
  }
}
