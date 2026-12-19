// Integration test of the daily statistics in Postgres. Skipped without CREW_TEST_DATABASE_URL.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOUR_MS, type StatsDayFile } from '../../../shared/daystats.module';
import type { AgentInfo } from '../../../shared/types.type';
import { DayStatsService } from '../../history/daystats.module';
import { importLegacyFiles } from '../import-legacy.util';
import { adminUrl, throwawayDatabase } from '../test-database.module';
import { PgDayStatsStorage } from './daystats.module';

const T0 = Date.UTC(2026, 9, 8, 10);
const zero = { waiting: 0, working: 0, idle: 0, shell: 0 };
const noCounts = { prompts: 0, toolCalls: 0, tasksDone: 0, tokensIn: 0, tokensOut: 0, costUSD: 0 };

/** A day with everything in it: two hours, rooms and accounts split, who was present, names and a wait still open. */
function fullDay(): StatsDayFile {
  return {
    version: 1,
    day: '2026-10-08',
    updatedAt: T0 + 5_000,
    hours: [
      {
        t: T0,
        ms: { waiting: 90_000, working: 1_200_000, idle: 300_000, shell: 4_000 },
        waitWallMs: 90_000,
        counts: { prompts: 3, toolCalls: 41, tasksDone: 2, tokensIn: 123_456_789, tokensOut: 9_876, costUSD: 1.25 },
        rooms: [
          [
            '/p/loja',
            {
              ms: { waiting: 90_000, working: 1_200_000, idle: 300_000, shell: 4_000 },
              counts: { prompts: 3, toolCalls: 41, tasksDone: 2, tokensIn: 123_456_789, tokensOut: 9_876, costUSD: 1.25 },
            },
          ],
        ],
        accounts: [['.claude', { ms: { ...zero, working: 1_200_000 }, counts: { ...noCounts, prompts: 3 } }]],
        agents: [
          ['m:sess-1', '/p/loja', '.claude'],
          ['s:sub-1', '/p/loja', '.claude'],
        ],
      },
      {
        t: T0 + HOUR_MS,
        ms: { ...zero, idle: 60_000 },
        waitWallMs: 0,
        counts: noCounts,
        rooms: [],
        accounts: [],
        agents: [['m:sess-1', '/p/loja', '.claude']],
      },
    ],
    rooms: [['/p/loja', 'loja']],
    accounts: [['.claude', { name: 'Conta C', short: 'C', color: '#f08a3c' }]],
    waits: [
      {
        agentId: '.claude:1',
        agentName: 'Ana',
        roomId: '/p/loja',
        account: '.claude',
        start: T0,
        end: T0 + 90_000,
        reason: 'aprovar uma permissão',
      },
      { agentId: '.claude:2', agentName: 'Bia', roomId: '/p/loja', account: '.claude', start: T0 + 10_000, end: T0 + 20_000, open: true },
    ],
  };
}

describe.skipIf(!adminUrl)('daily statistics in Postgres', () => {
  const database = throwawayDatabase();
  const storage = () => new PgDayStatsStorage(database.db);

  it('stores a whole day as rows and reads it back the same', async () => {
    await storage().saveDay(fullDay());
    expect(await storage().loadAll()).toEqual([fullDay()]);
    const { rows } = await database.pool.query<{ t: string; n: number }>(
      "select 'hours' t, count(*)::int n from history.day_stats_hours union all select 'parts', count(*)::int from history.day_stats_parts union all select 'presence', count(*)::int from history.day_stats_presence union all select 'labels', count(*)::int from history.day_stats_labels union all select 'waits', count(*)::int from history.day_stats_waits",
    );
    expect(Object.fromEntries(rows.map((r) => [r.t, r.n]))).toEqual({ hours: 2, parts: 2, presence: 3, labels: 2, waits: 2 });
  });

  it('saving a day again replaces it: nothing of the old one is left', async () => {
    const small = fullDay();
    small.hours = small.hours.slice(0, 1);
    small.hours[0].rooms = [];
    small.hours[0].agents = [];
    small.waits = [];
    small.rooms = [];
    await storage().saveDay(small);
    expect(await storage().loadAll()).toEqual([small]);
    expect((await database.pool.query('select 1 from history.day_stats_parts')).rowCount).toBe(1);
  });

  it('keeps a big day: more rows than fit in one INSERT', async () => {
    const big = fullDay();
    big.day = '2026-10-09';
    big.hours[0].agents = Array.from({ length: 1_300 }, (_, i) => [`s:sub-${i}`, '/p/loja', '.claude'] as [string, string, string]);
    big.waits = Array.from({ length: 1_000 }, (_, i) => ({
      agentId: `a${i}`,
      agentName: `Agent ${i}`,
      roomId: '/p/loja',
      account: '.claude',
      start: T0 + i,
      end: T0 + i + 5_000,
    }));
    await storage().saveDay(big);
    const back = (await storage().loadAll()).find((d) => d.day === '2026-10-09')!;
    expect(back.hours[0].agents).toHaveLength(1_300);
    expect(back.waits).toHaveLength(1_000);
  });

  it('deletes the days before a date, with everything that hangs from them', async () => {
    await storage().deleteBefore('2026-10-09');
    expect((await storage().loadAll()).map((d) => d.day)).toEqual(['2026-10-09']);
    expect((await database.pool.query("select 1 from history.day_stats_hours where day < '2026-10-09'")).rowCount).toBe(0);
    await storage().deleteBefore('2099-01-01');
    expect(await storage().loadAll()).toEqual([]);
    for (const t of ['hours', 'parts', 'presence', 'labels', 'waits'])
      expect((await database.pool.query(`select 1 from history.day_stats_${t}`)).rowCount, t).toBe(0);
  });

  it('the service keeps the day across a restart', async () => {
    const clock = { now: T0 };
    const agent: AgentInfo = {
      id: 'a',
      kind: 'main',
      roomId: '/p/loja',
      name: 'Ana',
      look: 'f',
      role: 'Agente principal',
      sessionId: 'sess-a',
      account: '.claude',
      status: 'working',
      recent: [],
      tasks: [],
      startedAt: T0,
      lastEventAt: T0,
      statusSince: T0,
      stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
      seed: 1,
    };
    const snap = {
      agents: [agent],
      rooms: [{ id: '/p/loja', name: 'loja', path: '/p/loja', slot: 0, seed: 1, createdAt: 0 }],
      accounts: [
        {
          id: '.claude',
          short: 'C',
          name: 'Conta C',
          color: '#f08a3c',
          configDir: '~/.claude',
          sessions: 1,
          usageStatus: 'disabled' as const,
        },
      ],
      meta: { demo: false, sources: [], startedAt: 0, version: 't' },
    };
    const make = () => new DayStatsService({ storage: storage(), tz: 'UTC', now: () => clock.now, snapshot: () => snap });
    const a = make();
    await a.load();
    a.sample();
    while (clock.now < T0 + 30_000) {
      clock.now += 1_000;
      a.sample();
    }
    await a.stop();

    const b = make();
    await b.load();
    expect(b.day('2026-10-08', 'UTC')!.stats.totals.ms.working).toBe(30_000);
  });

  it('imports the old stats/ files once, then renames them', async () => {
    await storage().deleteBefore('2099-01-01');
    const dir = mkdtempSync(join(tmpdir(), 'crew-import-stats-'));
    try {
      mkdirSync(join(dir, 'stats'));
      writeFileSync(join(dir, 'stats', '2026-10-08.json'), JSON.stringify(fullDay()));
      writeFileSync(join(dir, 'stats', '2026-10-07.json'), '{ not json');
      writeFileSync(join(dir, 'stats', 'outro.txt'), 'não mexe');

      const result = await importLegacyFiles(database.db, dir);
      expect(result.statsDays).toBe(1);
      expect(await storage().loadAll()).toEqual([fullDay()]);
      // The good file is kept as a backup, the unreadable one stays where it is, and the rest is not touched.
      expect(readdirSync(join(dir, 'stats')).sort()).toEqual(['2026-10-07.json', '2026-10-08.json.imported', 'outro.txt']);
      expect((await importLegacyFiles(database.db, dir)).statsDays).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
