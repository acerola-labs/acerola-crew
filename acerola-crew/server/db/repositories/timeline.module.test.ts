// Integration test of the timeline in Postgres. Skipped without CREW_TEST_DATABASE_URL.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTimeline, type TimelineRecord } from '../../../shared/timeline/timeline.module';
import type { OfficeSnapshot } from '../../../shared/types.type';
import { TimelineRecorder, type TimelineRow } from '../../history/timeline.module';
import { importLegacyFiles } from '../import-legacy.util';
import { adminUrl, throwawayDatabase } from '../test-database.module';
import { PgTimelineStorage } from './timeline.module';

const T0 = new Date(2026, 9, 7, 10).getTime();
const keyframe = (at: number): TimelineRecord => ({ t: 'k', at, v: 1, every: 300_000, boot: true, rooms: [], agents: [], accounts: [] });
const row = (day: string, record: TimelineRecord): TimelineRow => ({
  day,
  at: record.at,
  record,
  bytes: Buffer.byteLength(JSON.stringify(record)) + 1,
});

async function collect(lines: AsyncIterable<string>): Promise<string> {
  let out = '';
  for await (const l of lines) out += l;
  return out;
}

describe.skipIf(!adminUrl)('timeline in Postgres', () => {
  const database = throwawayDatabase();
  const storage = () => new PgTimelineStorage(database.db);

  it('stores records, sums the size of a day and lists the days with their first and last record', async () => {
    const k = keyframe(T0);
    const d: TimelineRecord = { t: 'd', at: T0 + 2_000, agents: [['a', null]] };
    const older = keyframe(T0 - 86_400_000);
    await storage().append([row('2026-10-07', k), row('2026-10-07', d), row('2026-10-06', older)]);
    expect(await storage().dayBytes('2026-10-07')).toBe(row('2026-10-07', k).bytes + row('2026-10-07', d).bytes);
    expect(await storage().dayBytes('2026-01-01')).toBe(0);
    expect(await storage().days()).toEqual([
      { day: '2026-10-07', bytes: row('2026-10-07', k).bytes + row('2026-10-07', d).bytes, from: T0, to: T0 + 2_000 },
      { day: '2026-10-06', bytes: row('2026-10-06', older).bytes, from: T0 - 86_400_000, to: T0 - 86_400_000 },
    ]);
  });

  it('reads a day back in order as JSON lines, across pages', async () => {
    const records: TimelineRecord[] = Array.from({ length: 1_203 }, (_, i) =>
      i === 0 ? keyframe(T0) : { t: 'd', at: T0 + i, agents: [[`a${i}`, null]] },
    );
    await storage().append(records.map((r) => row('2026-10-08', r)));
    const text = await collect(storage().lines('2026-10-08'));
    expect(text.endsWith('\n')).toBe(true);
    expect(parseTimeline(text)).toEqual(records);
    expect(await collect(storage().lines('2026-12-31'))).toBe('');
  });

  it('deletes the days before a date', async () => {
    await storage().pruneBefore('2026-10-08');
    expect((await storage().days()).map((x) => x.day)).toEqual(['2026-10-08']);
  });

  it('the recorder writes to it, and a restart counts the size already there', async () => {
    await storage().pruneBefore('2099-01-01');
    let now = T0;
    const snap = (): OfficeSnapshot => ({
      rev: 1,
      serverTime: now,
      rooms: [],
      agents: [],
      accounts: [],
      meta: { demo: false, sources: [], startedAt: T0, version: 't' },
    });
    const a = new TimelineRecorder({ storage: storage(), now: () => now });
    a.ingest(snap());
    now += 1_000;
    await a.stop();
    const days = await storage().days();
    expect(days).toHaveLength(1);
    expect(parseTimeline(await collect(storage().lines(days[0].day))).map((r) => r.t)).toEqual(['k', 'end']);

    const b = new TimelineRecorder({ storage: storage(), now: () => now });
    await b.init();
    b.ingest(snap());
    expect(b.state.bytes).toBeGreaterThan(days[0].bytes);
    await b.flush();
  });

  it('imports the old timeline/ files once, then renames them', async () => {
    await storage().pruneBefore('2099-01-01');
    const dir = mkdtempSync(join(tmpdir(), 'crew-import-timeline-'));
    try {
      mkdirSync(join(dir, 'timeline'));
      const good = [keyframe(T0), { t: 'd', at: T0 + 1_000, agents: [] }, { t: 'end', at: T0 + 2_000 }]
        .map((r) => JSON.stringify(r))
        .join('\n');
      writeFileSync(join(dir, 'timeline', '2026-10-07.jsonl'), `${good}\n`);
      writeFileSync(join(dir, 'timeline', '2026-10-06.jsonl'), 'não é json\n');
      writeFileSync(join(dir, 'timeline', 'anotacoes.txt'), 'não mexe');

      const result = await importLegacyFiles(database.db, dir);
      expect(result.timelineDays).toBe(1);
      expect(parseTimeline(await collect(storage().lines('2026-10-07'))).map((r) => r.t)).toEqual(['k', 'd', 'end']);
      expect(readdirSync(join(dir, 'timeline')).sort()).toEqual(['2026-10-06.jsonl', '2026-10-07.jsonl.imported', 'anotacoes.txt']);
      expect((await importLegacyFiles(database.db, dir)).timelineDays).toBe(0);

      // A day the database already has is never imported twice: the file stays where it is.
      writeFileSync(join(dir, 'timeline', '2026-10-07.jsonl'), `${good}\n`);
      expect((await importLegacyFiles(database.db, dir)).timelineDays).toBe(0);
      expect(parseTimeline(await collect(storage().lines('2026-10-07')))).toHaveLength(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
