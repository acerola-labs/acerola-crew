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

const measuresOf = (part: { ms: StatusMs; counts: StatsCounts }) => ({
  msWaiting: part.ms.waiting,
  msWorking: part.ms.working,
  msIdle: part.ms.idle,
  msShell: part.ms.shell,
  prompts: part.counts.prompts,
  toolCalls: part.counts.toolCalls,
  tasksDone: part.counts.tasksDone,
  tokensIn: part.counts.tokensIn,
  tokensOut: part.counts.tokensOut,
  costUsd: part.counts.costUSD,
});

const partOf = (row: ReturnType<typeof measuresOf>): StatsPart => ({
  ms: { waiting: row.msWaiting, working: row.msWorking, idle: row.msIdle, shell: row.msShell },
  counts: {
    prompts: row.prompts,
    toolCalls: row.toolCalls,
    tasksDone: row.tasksDone,
    tokensIn: row.tokensIn,
    tokensOut: row.tokensOut,
    costUSD: row.costUsd,
  },
});

/** Postgres implementation of the daily statistics storage: a day is spread over rows and put back together on load. */
export class PgDayStatsStorage implements DayStatsStorage {
  constructor(private readonly database: Db) {}

  async loadAll(): Promise<StatsDayFile[]> {
    const days = await this.database.select().from(dayStats).orderBy(asc(dayStats.day));
    const out = new Map<string, StatsDayFile>();
    for (const dayRow of days)
      out.set(dayRow.day, {
        version: 1,
        day: dayRow.day,
        updatedAt: dayRow.updatedAt.getTime(),
        hours: [],
        rooms: [],
        accounts: [],
        waits: [],
      });

    // Hours first (every other table hangs from one), keyed by day and start so the parts and the presence find them.
    const hours = new Map<string, StatsDayFile['hours'][number]>();
    for (const row of await this.database.select().from(dayStatsHours).orderBy(asc(dayStatsHours.hourStart))) {
      const file = out.get(row.day);
      if (!file) continue;
      const part = partOf(row);
      const hour: StatsDayFile['hours'][number] = {
        t: row.hourStart.getTime(),
        ms: part.ms,
        waitWallMs: row.waitWallMs,
        counts: part.counts,
        rooms: [],
        accounts: [],
        agents: [],
      };
      file.hours.push(hour);
      hours.set(`${row.day}|${hour.t}`, hour);
    }
    for (const row of await this.database.select().from(dayStatsParts)) {
      const hour = hours.get(`${row.day}|${row.hourStart.getTime()}`);
      if (hour) (row.kind === 'room' ? hour.rooms : hour.accounts).push([row.itemKey, partOf(row)]);
    }
    for (const row of await this.database.select().from(dayStatsPresence)) {
      hours.get(`${row.day}|${row.hourStart.getTime()}`)?.agents.push([row.agentKey, row.roomKey, row.accountKey]);
    }
    for (const row of await this.database.select().from(dayStatsLabels)) {
      const file = out.get(row.day);
      if (!file) continue;
      if (row.kind === 'room') file.rooms.push([row.itemKey, row.name]);
      else
        file.accounts.push([row.itemKey, { name: row.name, short: row.short ?? '?', color: row.color ?? '#8b98b3' } satisfies AccountMeta]);
    }
    for (const row of await this.database.select().from(dayStatsWaits).orderBy(asc(dayStatsWaits.id))) {
      const file = out.get(row.day);
      if (!file) continue;
      const wait: WaitRecord = {
        agentId: row.agentKey,
        agentName: row.agentName,
        roomId: row.roomKey,
        account: row.accountKey,
        start: row.startedAt.getTime(),
        end: row.endedAt.getTime(),
      };
      if (row.reason) wait.reason = row.reason;
      if (row.isOpen) wait.open = true;
      file.waits.push(wait);
    }
    return [...out.values()];
  }

  async saveDay(file: StatsDayFile): Promise<void> {
    const day = file.day;
    await this.database.transaction(async (transaction) => {
      await transaction
        .insert(dayStats)
        .values({ day, updatedAt: new Date(file.updatedAt || Date.now()) })
        .onConflictDoUpdate({ target: dayStats.day, set: { updatedAt: sql`excluded.updated_at` } });
      // The whole day is replaced: deleting the hours also deletes their parts and presence (ON DELETE CASCADE).
      await transaction.delete(dayStatsHours).where(sql`${dayStatsHours.day} = ${day}`);
      await transaction.delete(dayStatsLabels).where(sql`${dayStatsLabels.day} = ${day}`);
      await transaction.delete(dayStatsWaits).where(sql`${dayStatsWaits.day} = ${day}`);

      await insertAll(file.hours, (chunk) =>
        transaction
          .insert(dayStatsHours)
          .values(chunk.map((hour) => ({ day, hourStart: new Date(hour.t), waitWallMs: hour.waitWallMs, ...measuresOf(hour) }))),
      );
      const parts = file.hours.flatMap((hour) => [
        ...hour.rooms.map(([itemKey, part]) => ({ day, hourStart: new Date(hour.t), kind: 'room', itemKey, ...measuresOf(part) })),
        ...hour.accounts.map(([itemKey, part]) => ({ day, hourStart: new Date(hour.t), kind: 'account', itemKey, ...measuresOf(part) })),
      ]);
      await insertAll(parts, (chunk) => transaction.insert(dayStatsParts).values(chunk));
      const presence = file.hours.flatMap((hour) =>
        hour.agents.map(([agentKey, roomKey, accountKey]) => ({ day, hourStart: new Date(hour.t), agentKey, roomKey, accountKey })),
      );
      await insertAll(presence, (chunk) => transaction.insert(dayStatsPresence).values(chunk));

      const labels = [
        ...file.rooms.map(([itemKey, name]) => ({ day, kind: 'room', itemKey, name, short: null, color: null })),
        ...file.accounts.map(([itemKey, meta]) => ({
          day,
          kind: 'account',
          itemKey,
          name: meta.name,
          short: meta.short,
          color: meta.color,
        })),
      ];
      await insertAll(labels, (chunk) => transaction.insert(dayStatsLabels).values(chunk));
      await insertAll(file.waits, (chunk) =>
        transaction.insert(dayStatsWaits).values(
          chunk.map((wait) => ({
            day,
            agentKey: wait.agentId,
            agentName: wait.agentName,
            roomKey: wait.roomId,
            accountKey: wait.account,
            startedAt: new Date(wait.start),
            endedAt: new Date(wait.end),
            reason: wait.reason ?? null,
            isOpen: wait.open === true,
          })),
        ),
      );
    });
  }

  async deleteBefore(key: string): Promise<void> {
    await this.database.delete(dayStats).where(lt(dayStats.day, key));
  }
}
