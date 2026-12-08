// Postgres implementation of the timeline store (history.timeline_frames): one row per record, read back in order.
import { lt, sql } from 'drizzle-orm';
import type { TimelineDayInfo, TimelineRow, TimelineStorage } from '../../history/timeline.module';
import type { Db } from '../client.util';
import { timelineFrames } from '../schema/all-tables.module';

/** Rows per INSERT (a keyframe can be tens of KB) and per page when a day is streamed to the player. */
const INSERT_CHUNK = 200;
const PAGE = 500;

/** Postgres-backed timeline store: appends, prunes and streams the records of each day. */
export class PgTimelineStorage implements TimelineStorage {
  constructor(private readonly database: Db) {}

  async append(rows: TimelineRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      await this.database
        .insert(timelineFrames)
        .values(
          rows
            .slice(i, i + INSERT_CHUNK)
            .map((row) => ({ day: row.day, at: new Date(row.at), kind: row.record.t, bytes: row.bytes, payload: row.record })),
        );
    }
  }

  async dayBytes(day: string): Promise<number> {
    const { rows } = await this.database.execute<{ n: number }>(
      sql`select coalesce(sum(bytes), 0)::float8 as n from history.timeline_frames where day = ${day}`,
    );
    return rows[0]?.n ?? 0;
  }

  async pruneBefore(day: string): Promise<void> {
    await this.database.delete(timelineFrames).where(lt(timelineFrames.day, day));
  }

  async days(): Promise<TimelineDayInfo[]> {
    const { rows } = await this.database.execute<{ day: string; bytes: number; from: number; to: number }>(sql`
      select day::text as day, sum(bytes)::float8 as bytes, (extract(epoch from min(at)) * 1000)::float8 as "from", (extract(epoch from max(at)) * 1000)::float8 as "to"
      from history.timeline_frames group by day order by day desc`);
    return rows.map((row) => ({ day: row.day, bytes: row.bytes, from: Math.round(row.from), to: Math.round(row.to) }));
  }

  async *lines(day: string): AsyncIterable<string> {
    // Pages by id instead of one big query: a day can be tens of MB and the player starts reading at once.
    let after = 0;
    for (;;) {
      const { rows } = await this.database.execute<{ id: number; line: string }>(
        sql`select id, payload::text as line from history.timeline_frames where day = ${day} and id > ${after} order by id limit ${PAGE}`,
      );
      if (!rows.length) return;
      yield rows.map((row) => `${row.line}\n`).join('');
      // pg returns bigint as text; ids stay far below 2^53.
      after = Number(rows[rows.length - 1].id);
      if (rows.length < PAGE) return;
    }
  }
}
