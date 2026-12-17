/// <reference types="node" />
// Regression net for the social life of the office. Three seeded scenarios run the whole simulation for minutes and fingerprint
// (FNV-1a) the social state of every frame: gatherings, speech bubbles, floaters, events and wallets. A refactor must leave every
// checkpoint untouched. When the behaviour changes ON PURPOSE, regenerate the file and review the new outcome:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/world/social/social.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AgentInfo, OfficeSnapshot, RoomInfo } from '../../../../shared/types.type';
import type { Appearance, ArtModule, RoomTheme } from '../../art/api.type';
import { DEFAULT_WORLD_OPTIONS } from '../api.module';
import { Sim } from '../sim/sim.module';
import type { GatherKind } from './gathering/gathering.module';

process.env.TZ = 'UTC';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'social.golden.json');
const T0 = 1_700_000_000_000;
const FPS = 30;
/** One checkpoint every this many seconds of simulated time. */
const CHECKPOINT_SECONDS = 15;

const theme: RoomTheme = {
  carpet: '#4f6d8f',
  carpet2: '#486685',
  wall: { base: '#e6e2da', trim: '#9a8f80', pattern: 'plain' },
  accent: '#3f7fd8',
  deskVariant: 'wood',
  chairVariant: 'black',
};
const appearance: Appearance = {
  skin: '#f0c8a0',
  hair: '#3a2a20',
  hairStyle: 'short',
  eyes: '#222',
  top: '#3f7fd8',
  topAccent: '#fff',
  topStyle: 'tshirt',
  bottom: '#333',
  shoes: '#111',
  accessory: 'none',
  accessoryColor: '#000',
  lanyard: null,
  look: 'm',
};
const art = { appearanceFromSeed: () => appearance, roomTheme: () => theme } as unknown as ArtModule;

function room(id: string, slot: number): RoomInfo {
  return { id, name: id.replace('/', ''), path: id, slot, seed: slot * 99 + 7, createdAt: T0 };
}

function agent(id: string, roomId: string, status: AgentInfo['status'], extra: Partial<AgentInfo> = {}): AgentInfo {
  let seed = 0;
  for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  return {
    id,
    kind: 'main',
    roomId,
    name: id[0].toUpperCase() + id.slice(1),
    look: 'f',
    role: 'Agente principal',
    sessionId: `s-${id}`,
    account: '.claude',
    status,
    recent: [],
    tasks: [],
    startedAt: T0,
    lastEventAt: T0,
    statusSince: T0,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: seed * 2654435761,
    ...extra,
  };
}

function snap(rooms: RoomInfo[], agents: AgentInfo[], rev: number): OfficeSnapshot {
  return {
    rev,
    serverTime: T0,
    rooms,
    agents,
    accounts: [{ id: '.claude', short: 'C', name: 'Conta C', color: '#f08a3c', configDir: '~/.claude', sessions: 1, usageStatus: 'ok' }],
    meta: { demo: true, sources: [], startedAt: T0, version: 't' },
  };
}

const ROOMS = [room('/a', 0), room('/b', 1), room('/c', 2)];
const NAMES = ['ana', 'caio', 'davi', 'bia', 'edu', 'fabi', 'gil', 'hana'];

function crowd(
  count: number,
  status: (index: number) => AgentInfo['status'],
  extra: (index: number) => Partial<AgentInfo> = () => ({}),
): AgentInfo[] {
  return NAMES.slice(0, count).map((id, index) => agent(id, ROOMS[index % ROOMS.length].id, status(index), extra(index)));
}

/** Fingerprint accumulator over the strings it is fed. */
class Fingerprint {
  private hash = 0x811c9dc5;
  feed(text: string): void {
    for (let i = 0; i < text.length; i++) {
      this.hash ^= text.charCodeAt(i);
      this.hash = Math.imul(this.hash, 0x01000193);
    }
  }
  hex(): string {
    return (this.hash >>> 0).toString(16).padStart(8, '0');
  }
}

/** Everything social that a frame can show, as one string. */
function frameDigest(sim: Sim): string {
  const social = sim.social;
  const gatherings = [...social.gatherings].map((g) => ({
    id: g.id,
    kind: g.kind,
    phase: g.phase,
    step: g.step,
    score: g.score,
    bet: g.bet,
    ties: g.ties,
    rematches: g.rematches,
    gestures: g.gestures,
    winner: g.winner,
    loser: g.loser,
    until: Math.round(g.until),
    nextAt: Math.round(g.nextAt),
    program: g.program,
    lastLine: g.lastLine,
    lastSpeaker: g.lastSpeaker,
    pool: g.pool,
    pending: g.pending,
    members: g.members.map((m) => [
      m.id,
      m.role,
      m.spot,
      m.tile ?? null,
      m.arrived,
      m.left,
      m.late ?? false,
      m.pose,
      m.held,
      m.actPose,
      m.actHeld,
      Math.round(m.actUntil),
      m.carry,
    ]),
  }));
  const chars = [...sim.chars.values()].map((c) => [
    c.id,
    c.sayText,
    Math.round(c.sayUntil),
    c.chatEmoji,
    c.icon,
    c.mode,
    c.dir,
    c.gathering ? c.gathering.id : null,
  ]);
  const wallets = NAMES.map((id) => social.wallets.get(id) ?? null);
  return JSON.stringify([gatherings, chars, social.floaters, social.events, wallets]);
}

interface Scenario {
  seconds: number;
  /** Applied at the start of each simulated second (for scripted snapshots and forced gatherings). */
  onSecond?: (sim: Sim, second: number, now: number) => void;
  setup: () => AgentInfo[];
}

const FORCED: GatherKind[] = ['tv', 'videogame', 'arcade', 'pingpong', 'kitchen', 'talk', 'rps', 'mirror'];

const SCENARIOS: Record<string, Scenario> = {
  idleOffice: { seconds: 600, setup: () => crowd(6, () => 'idle') },
  forcedKinds: {
    seconds: 480,
    setup: () => crowd(4, () => 'idle'),
    onSecond: (sim, second, now) => {
      if (second % 60 === 5) sim.social.force(FORCED[(second / 60) | 0], now, NAMES.slice(0, 4));
    },
  },
  workAndShell: {
    seconds: 600,
    setup: () =>
      crowd(
        8,
        (index) => (index % 3 === 0 ? 'shell' : 'idle'),
        (index) =>
          index % 3 === 0 ? { shells: [{ id: `b${index}`, label: 'Tests', startedAt: T0, background: true, kind: 'shell' as const }] } : {},
      ),
    onSecond: (sim, second, now) => {
      if (second % 45 !== 44) return;
      const round = (second + 1) / 45;
      const tasks = [{ id: `t${round}`, title: `Task ${round}`, status: 'completed' as const }];
      const done = crowd(
        8,
        (index) => ((index + round) % 4 === 0 ? 'working' : 'idle'),
        (index) => ({ tasks, activity: { id: `a${round}-${index}`, kind: 'done' as const, icon: '✅', text: 'Done', at: now } }),
      );
      sim.applySnapshot(snap(ROOMS, done, 10 + round), now);
    },
  },
};

function runScenario(scenario: Scenario): { checkpoints: string[]; events: number } {
  const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'lively' }));
  let now = T0;
  sim.applySnapshot(snap(ROOMS, scenario.setup(), 1), now);
  const total = new Fingerprint();
  const checkpoints: string[] = [];
  for (let second = 0; second < scenario.seconds; second++) {
    scenario.onSecond?.(sim, second, now);
    for (let frame = 0; frame < FPS; frame++) {
      now += 1000 / FPS;
      sim.update(1 / FPS, now);
      total.feed(frameDigest(sim));
    }
    if ((second + 1) % CHECKPOINT_SECONDS === 0) checkpoints.push(total.hex());
  }
  return { checkpoints, events: sim.social.events.length };
}

function readGolden(): Record<string, string[]> {
  try {
    return JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as Record<string, string[]>;
  } catch {
    return {};
  }
}

describe('social golden', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    it(`scenario ${name} matches the recorded fingerprints`, () => {
      const { checkpoints, events } = runScenario(scenario);
      // the scenario must actually exercise the games and bets, or the fingerprints prove nothing
      expect(events).toBeGreaterThan(0);
      if (process.env.UPDATE_GOLDEN) {
        writeFileSync(GOLDEN_FILE, JSON.stringify({ ...readGolden(), [name]: checkpoints }, null, 1) + '\n');
        return;
      }
      expect(checkpoints).toEqual(readGolden()[name]);
    });
  }
});
