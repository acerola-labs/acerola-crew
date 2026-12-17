/// <reference types="node" />
// Regression net for timeline.module.ts: a chain of rich office snapshots goes through compaction, diffing, replaying, parsing
// and restoring, and every intermediate result is compared with timeline.golden.json. Re-record only on purpose:
//
//   UPDATE_GOLDEN=1 npx vitest run shared/timeline.golden.test.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { AccountInfo, AgentInfo, OfficeSnapshot, RoomInfo } from '../types.type';

vi.hoisted(() => {
  process.env.TZ = 'UTC';
});

import {
  activityId,
  applyChanges,
  compactAccount,
  compactActivity,
  compactAgent,
  compactRoom,
  compactShell,
  compactSnapshot,
  dayKey,
  dayStart,
  diffFrames,
  emptyFrame,
  frameOf,
  isDayKey,
  isDemoId,
  keyframeOf,
  parseTimeline,
  shiftDay,
  toAccountInfo,
  toActivity,
  toAgentInfo,
  toRoomInfo,
  type TimelineFrame,
} from './timeline.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'timeline.golden.json');
const T0 = Date.UTC(2026, 9, 7, 10, 0, 0);

function room(id: string, extra: Partial<RoomInfo> = {}): RoomInfo {
  return { id, name: `Room ${id}`, path: `/p/${id}`, slot: 1, seed: 7, createdAt: T0, ...extra };
}

function agent(id: string, extra: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id,
    kind: 'main',
    roomId: '/p/a',
    name: 'Marina',
    look: 'f',
    role: 'Agente principal',
    sessionId: `s-${id}`,
    account: '.claude',
    status: 'working',
    recent: [],
    tasks: [{ id: '1', title: 'tarefa', status: 'pending' }],
    startedAt: T0,
    lastEventAt: T0,
    statusSince: T0,
    stats: { toolCalls: 3, tokensIn: 10, tokensOut: 5, subagents: 0 },
    seed: 42,
    ...extra,
  };
}

function account(id: string, extra: Partial<AccountInfo> = {}): AccountInfo {
  return {
    id,
    short: id.slice(0, 2),
    name: `Account ${id}`,
    color: '#abc',
    configDir: `/home/${id}`,
    sessions: 2,
    usageStatus: 'ok',
    ...extra,
  } as AccountInfo;
}

const LONG = 'x'.repeat(400);
const ACTIVITY = { id: 'a1', kind: 'run', icon: '🧪', text: LONG, at: T0 + 5, tool: 'Bash', error: true, detail: 'secret detail' } as const;

function snapshots(): OfficeSnapshot[] {
  const rooms = [room('/p/a'), room('/p/b', { slot: 2 }), room('demo:r', { slot: 3 })];
  const usage = {
    source: 'statusline',
    fetchedAt: T0,
    fiveHour: { utilization: 0.5, resetsAt: T0 + 9 },
    sevenDay: { utilization: 0.1, resetsAt: T0 + 99 },
    noQuota: true,
    windows: [{ label: 'w', utilization: 0.2 }],
  };
  const accounts = [
    account('acc1', { plan: 'pro', provider: 'codex', usage: usage as unknown as AccountInfo['usage'] }),
    account('acc2'),
    account('demo:acc'),
  ];
  const agents = [
    agent('a1', {
      activity: ACTIVITY as unknown as AgentInfo['activity'],
      title: LONG,
      waitingFor: 'x',
      parentId: 'a0',
      provider: 'codex',
      background: true,
      parts: { hair: 3 } as unknown as AgentInfo['parts'],
    }),
    agent('a2', {
      shells: [
        { id: 'j1', label: LONG, startedAt: T0, background: true, kind: 'shell', command: 'npm test' },
      ] as unknown as AgentInfo['shells'],
      parts: {} as unknown as AgentInfo['parts'],
    }),
    agent('demo:a3', { status: 'idle' }),
  ];
  const first: OfficeSnapshot = { rooms, agents, accounts } as unknown as OfficeSnapshot;
  const second: OfficeSnapshot = {
    rooms: [rooms[0], room('/p/b', { slot: 5, name: 'Renamed' })],
    agents: [
      agent('a1', {
        activity: { ...ACTIVITY, text: 'short', at: T0 + 50 } as unknown as AgentInfo['activity'],
        status: 'waiting',
        statusSince: T0 + 20,
        parts: { hair: 4 } as unknown as AgentInfo['parts'],
      }),
      agent('a4'),
    ],
    accounts: [
      account('acc1', {
        plan: 'max',
        usage: { ...usage, noQuota: undefined, fiveHour: { utilization: 0.7, resetsAt: T0 + 9 } } as unknown as AccountInfo['usage'],
      }),
      account('acc3'),
    ],
  } as unknown as OfficeSnapshot;
  const third: OfficeSnapshot = { rooms: [], agents: [], accounts: [] } as unknown as OfficeSnapshot;
  return [first, second, second, third];
}

function mapToObject<T>(map: Map<string, T>): Record<string, T> {
  return Object.fromEntries(map);
}

function frameToObject(frame: TimelineFrame): Record<string, unknown> {
  return { rooms: mapToObject(frame.rooms), agents: mapToObject(frame.agents), accounts: mapToObject(frame.accounts) };
}

function collect(): Record<string, unknown> {
  const snaps = snapshots();
  const frames = snaps.map((snap) => compactSnapshot(snap));
  const out: Record<string, unknown> = {};
  out.frames = frames.map(frameToObject);
  out.keyframes = frames.map((frame, index) => keyframeOf(frame, T0 + index * 1000, 60_000, index === 0));
  out.diffs = frames.slice(1).map((frame, index) => diffFrames(frames[index], frame));
  out.diffFromEmpty = diffFrames(emptyFrame(), frames[0]);
  out.noDiff = diffFrames(frames[1], frames[2]);
  const replay = frameOf(keyframeOf(frames[0], T0, 1));
  const replayed: unknown[] = [];
  for (let i = 1; i < frames.length; i++) {
    const changes = diffFrames(frames[i - 1], frames[i]);
    if (changes) applyChanges(replay, changes);
    replayed.push(frameToObject(replay));
  }
  out.replayed = replayed;
  const lonePatch = emptyFrame();
  applyChanges(lonePatch, {
    agents: [
      ['ghost', { status: 'idle' }],
      ['a1', { id: 'a1', roomId: 'r', name: 'n', status: 'idle', seed: 1, title: null }],
    ],
  });
  out.lonePatch = frameToObject(lonePatch);
  out.demo = ['demo:x', 'x', 'demo:', 'DEMO:x'].map(isDemoId);
  out.compactBits = [
    compactActivity(ACTIVITY as never),
    compactShell({ id: 's', label: LONG, startedAt: 1, background: false, kind: 'monitor', command: 'c' } as never),
    compactRoom(room('r'), true),
    compactAccount(account('z', { usage: { source: 'cache', fetchedAt: 1 } as unknown as AccountInfo['usage'] }), true),
    compactAgent(agent('q'), true),
  ];
  const lines = [
    JSON.stringify(out.keyframes && (out.keyframes as unknown[])[0]),
    'not json',
    '',
    JSON.stringify({ t: 'd', at: T0 - 100, agents: [] }),
    JSON.stringify({ t: 'd', at: T0 + 100, rooms: 'bad' }),
    JSON.stringify({ t: 'end', at: T0 + 200, reason: 'limit' }),
    JSON.stringify({ t: 'k', at: 'x' }),
    JSON.stringify({ t: 'zzz', at: 5 }),
    JSON.stringify([1]),
    'null',
  ];
  const parsed = parseTimeline(lines.join('\n'));
  out.parsed = parsed;
  const restored = frames[0];
  out.restored = [...restored.agents.values()].map((a) => [
    toAgentInfo(a),
    toAgentInfo(a, [toActivity(a.id, { kind: 'run', icon: 'i', text: 't', at: 3 })]),
  ]);
  out.restoredRooms = [...restored.rooms.values()].map(toRoomInfo);
  out.restoredAccounts = [...restored.accounts.values()].map((a) => toAccountInfo(a, T0 + 1));
  out.activityId = activityId('a', { at: 5, kind: 'run' });
  out.days = [
    dayKey(T0),
    dayKey(0),
    dayKey(Date.UTC(2026, 11, 31, 23, 59)),
    isDayKey('2026-02-30'),
    isDayKey('2026-02-28'),
    isDayKey('1999-01-01'),
    isDayKey('2026-13-01'),
    isDayKey(5),
    isDayKey('2026-1-1'),
    dayStart('2026-10-07'),
    shiftDay('2026-03-01', -1),
    shiftDay('2026-12-31', 1),
    shiftDay('2024-02-28', 1),
  ];
  return out;
}

describe('timeline: golden outputs', () => {
  it('has not changed', () => {
    const current = JSON.parse(JSON.stringify(collect(), (_key, value) => (value === undefined ? '__undefined__' : value))) as Record<
      string,
      unknown
    >;
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current)}\n`);
      return;
    }
    expect(existsSync(GOLDEN_FILE)).toBe(true);
    const golden = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as Record<string, unknown>;
    // Compared as text: the order of the keys is part of the file format the server writes.
    for (const key of Object.keys(current)) expect(JSON.stringify(current[key]), key).toBe(JSON.stringify(golden[key]));
    expect(Object.keys(golden)).toEqual(Object.keys(current));
  });
});
