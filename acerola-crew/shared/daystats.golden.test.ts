// Regression net for the day statistics: a scripted tracker run, the demo history seeding, the day file round trip and the
// time zone helpers are serialized to daystats.golden.json. A refactor must leave it untouched. Rewrite it only when the
// behaviour changes ON PURPOSE (UPDATE_GOLDEN=1 npx vitest run shared/daystats.golden.test.ts) and review the diff.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  canonicalTimeZone,
  dayKeyOf,
  dayRange,
  daysFromHours,
  fileDaysCovering,
  fileDaysForQuery,
  forEachHour,
  isTimedStatus,
  isValidTimeZone,
  localHourOf,
  parseDayFile,
  queryDay,
  StatsBook,
  StatsTracker,
  systemTimeZone,
  type StatsView,
} from './daystats.module';
import { seedDemoHistory } from './demo/daystats.util';
import { mulberry32 } from './hash.util';
import type { AgentInfo, AgentStatus } from './types.type';

vi.hoisted(() => {
  process.env.TZ = 'UTC';
});

const GOLDEN_PATH = new URL('./daystats.golden.json', import.meta.url);
const SECOND = 1_000;
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 9, 8, 21, 0, 0);

/** Rounds every float so the serialized form does not depend on the last bits. */
function rounded(value: unknown): unknown {
  if (typeof value === 'number') return Math.round(value * 1e6) / 1e6;
  if (Array.isArray(value)) return value.map(rounded);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rounded(item)]));
  return value;
}

function agent(patch: Partial<AgentInfo> & { id: string }): AgentInfo {
  return {
    kind: 'main',
    roomId: '/p/shop',
    name: 'Ana',
    look: 'f',
    role: 'Agente principal',
    sessionId: `sess-${patch.id}`,
    account: '.claude',
    status: 'working',
    recent: [],
    tasks: [],
    startedAt: T0 - 2 * HOUR,
    lastEventAt: T0,
    statusSince: T0,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: 1,
    ...patch,
  };
}

const ROOMS = [
  { id: '/p/shop', name: 'shop' },
  { id: '/p/api', name: 'api' },
];
const ACCOUNTS = [
  { id: '.claude', name: 'Account C', short: 'C', color: '#f08a3c' },
  { id: '.claude-two', name: 'Account D', short: 'D', color: '#4aa8e8' },
];
const STATUSES: AgentStatus[] = ['working', 'waiting', 'idle', 'shell', 'working', 'working', 'offline'];

/** Scripted run: three agents, random statuses, growing numbers, a session change and a long pause. */
function scriptedTracker(): { book: StatsBook; tracker: StatsTracker; end: number } {
  const book = new StatsBook((time) => dayKeyOf(time, 'UTC'));
  const tracker = new StatsTracker(book, { startedAt: T0 - 600 * SECOND });
  const rng = mulberry32(7);
  const state = [0, 1, 2].map((index) => ({
    status: 'working' as AgentStatus,
    since: T0,
    tools: 40 * index,
    tokens: 1e5 * index,
    cost: 0.5 * index,
    session: 0,
  }));
  let now = T0;
  for (let step = 0; step < 6 * 3600; step++) {
    now += SECOND * (step === 9000 ? 400 : 1 + Math.floor(rng() * 2));
    const agents = state.flatMap((entry, index) => {
      if (rng() < 0.002) {
        entry.status = STATUSES[Math.floor(rng() * STATUSES.length)];
        entry.since = now - Math.floor(rng() * 800);
      }
      if (rng() < 0.05) entry.tools += Math.floor(rng() * 3);
      if (rng() < 0.05) entry.tokens += Math.floor(rng() * 30_000);
      if (rng() < 0.05) entry.cost += rng() * 0.2;
      if (step === 12_000 && index === 1) entry.session = 1;
      if (step === 15_000 && index === 2) entry.tools += 500;
      if (step % 5_000 > 4_700 && index === 2) return [];
      const recent = step % 700 === 0 ? [{ id: `p${step}-${index}`, kind: 'prompt' as const, icon: 'x', text: 'ask', at: now - 500 }] : [];
      return [
        agent({
          id: `agent-${index}`,
          kind: index === 2 ? 'sub' : 'main',
          roomId: index === 1 ? '/p/api' : '/p/shop',
          account: index === 1 ? '.claude-two' : '.claude',
          name: `Name${index}`,
          sessionId: `sess-${index}-${entry.session}`,
          status: entry.status,
          statusSince: entry.since,
          startedAt: index === 2 ? T0 + 100 * SECOND : T0 - HOUR,
          waitingFor: entry.status === 'waiting' ? 'approve a permission' : undefined,
          recent,
          tasks: [{ id: 't', title: 'task', status: step % 900 < 450 ? 'completed' : 'pending' }],
          stats: {
            toolCalls: entry.tools,
            tokensIn: entry.tokens,
            tokensOut: entry.tokens / 100,
            subagents: 0,
            costUSD: index === 0 ? undefined : entry.cost,
          },
        }),
      ];
    });
    tracker.observe({ agents, rooms: ROOMS, accounts: ACCOUNTS }, now);
  }
  return { book, tracker, end: now };
}

function dump(book: StatsBook, end: number): unknown {
  const files = book
    .list()
    .sort((left, right) => left.key.localeCompare(right.key))
    .map((day) => day.toFile());
  const queries = (['UTC', 'America/Sao_Paulo', 'Asia/Kolkata'] as const).flatMap((tz) =>
    ['2026-10-08', '2026-10-09'].map((key) => queryDay(book.list(), key, tz, end)),
  );
  return rounded({ files, queries });
}

const CODEX_VIEW: StatsView = {
  agents: [
    agent({ id: 'demo:1', roomId: 'demo:/dev/shop', account: 'demo:.claude' }),
    agent({ id: 'demo:2', roomId: 'demo:/dev/shop', account: 'demo:.codex', name: 'Bruno' }),
    agent({ id: 'demo:3', roomId: 'demo:/dev/pay', account: 'demo:.claude-two', name: 'Carla' }),
  ],
  rooms: [
    { id: 'demo:/dev/shop', name: 'shop' },
    { id: 'demo:/dev/pay', name: 'pay' },
  ],
  accounts: [
    { id: 'demo:.claude', name: 'Demo X', short: 'X', color: '#5cc97b' },
    { id: 'demo:.claude-two', name: 'Demo Y', short: 'Y', color: '#a77bf3' },
    { id: 'demo:.codex', name: 'Demo Codex', short: 'Z', color: '#f06fa0', provider: 'codex' } as StatsView['accounts'][number],
  ],
};

function seeded(tz: string, seed?: number): unknown {
  const now = Date.UTC(2026, 9, 8, 18, 30);
  const book = new StatsBook((time) => dayKeyOf(time, tz));
  seedDemoHistory(book, CODEX_VIEW, now, tz, seed);
  const days = [...new Set(book.list().map((day) => day.key))].sort();
  return rounded({
    files: book
      .list()
      .sort((left, right) => left.key.localeCompare(right.key))
      .map((day) => day.toFile()),
    queries: days.map((key) => queryDay(book.list(), key, tz, now)),
  });
}

function dayFileRoundTrip(): unknown {
  const raw = JSON.parse(
    JSON.stringify({
      version: 1,
      updatedAt: 5,
      hours: [
        {
          t: T0,
          ms: { working: 5, waiting: 'x', idle: 1e400, shell: 7 },
          waitWallMs: 3,
          counts: { prompts: 2, costUSD: 1.25 },
          rooms: [['room', { ms: { working: 3 }, counts: { tokensIn: 9 } }], 'junk', ['', {}]],
          accounts: [['acc', { ms: { idle: 4 } }]],
          agents: [['m:s', '/p', '.c'], ['s:x'], 5],
        },
        { t: T0 + 123, ms: { working: 1 } },
      ],
      rooms: [
        ['r1', 'Room one'],
        [1, 2],
        ['r2', ''],
      ],
      accounts: [
        ['.c', { name: 'C', short: 'CCCC', color: 'javascript:alert(1)' }],
        ['.d', { color: '#ABC' }],
        ['.e', 7],
      ],
      waits: [
        { agentId: 'a', start: T0, end: T0 - 1 },
        { agentId: 'b', agentName: 'B', start: T0, end: T0 + 10_000, open: true, reason: 'why', roomId: 'r1', account: '.c' },
        { agentId: 'c', start: T0, end: T0 + 5, extra: 1 },
        'junk',
      ],
    }),
  );
  const parsed = parseDayFile(raw, '2026-10-08');
  return rounded({
    parsed: parsed?.toFile(),
    refused: [parseDayFile(null, 'k'), parseDayFile({ version: 2, hours: [] }, 'k'), parseDayFile('x', 'k')],
  });
}

function zoneHelpers(): unknown {
  const zones = ['UTC', 'America/Sao_Paulo', 'Europe/Lisbon', 'Asia/Kolkata', 'America/Sao_Paulo'];
  const days = ['2018-11-04', '2026-03-29', '2026-10-25', '2026-10-08', '2024-02-29'];
  const instants = [Date.UTC(2026, 9, 8, 2, 59), Date.UTC(2026, 9, 8, 3, 0), Date.UTC(2026, 11, 31, 23, 45)];
  const hours: Array<[number, number]> = [];
  forEachHour(T0 + 1_234, T0 + 3 * HOUR + 5_678, (hour, ms) => hours.push([hour, ms]));
  return {
    ranges: days.flatMap((key) => zones.map((tz) => [key, tz, dayRange(key, tz)])),
    keys: instants.flatMap((at) => zones.map((tz) => [at, tz, dayKeyOf(at, tz), localHourOf(at, tz)])),
    canonical: ['america/sao_paulo', 'UTC', 'Etc/GMT+3', 'Marte/Olimpo', '../etc', '', 'a'.repeat(70)].map((tz) => [
      tz,
      canonicalTimeZone(tz),
      isValidTimeZone(tz),
    ]),
    system: systemTimeZone(),
    status: ['working', 'offline', 'x'].map((status) => isTimedStatus(status)),
    daysFromHours: [...daysFromHours([T0, T0 + 5 * HOUR, T0 + 30 * HOUR], 'America/Sao_Paulo')].sort(),
    covering: fileDaysCovering(T0, T0 + 50 * HOUR, 'UTC'),
    forQuery: fileDaysForQuery('2026-10-08', 'America/Sao_Paulo', 'UTC'),
    hours,
  };
}

function snapshot(): unknown {
  const { book, end } = scriptedTracker();
  return {
    tracker: dump(book, end),
    seedUtc: seeded('UTC', 42),
    seedSaoPaulo: seeded('America/Sao_Paulo'),
    dayFile: dayFileRoundTrip(),
    zones: rounded(zoneHelpers()),
  };
}

describe('day statistics golden', () => {
  it('matches the recorded behaviour', () => {
    const current = JSON.stringify(snapshot(), null, 1);
    if (process.env.UPDATE_GOLDEN === '1' || !existsSync(GOLDEN_PATH)) writeFileSync(GOLDEN_PATH, current);
    expect(current).toBe(readFileSync(GOLDEN_PATH, 'utf8'));
  });
});
