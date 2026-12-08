/// <reference types="node" />
// Regression net for the office simulation. A scripted scenario (arrivals, shells, delegation, room moves, dismissals, a
// visitor, a fast-forward) is run with fixed seeds; the full observable state is fingerprinted at checkpoints and compared with
// sim.golden.json. A refactor of the simulation must leave every fingerprint untouched. To record on purpose:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/world/sim/sim.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AgentInfo, OfficeSnapshot, RoomInfo } from '../../../../shared/types.type';
import type { Appearance, ArtModule, RoomTheme } from '../../art/api.type';
import { DEFAULT_WORLD_OPTIONS } from '../api.module';
import { visitorInfo } from './visitor.module';
import { Sim } from './sim.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'sim.golden.json');
const T0 = 1_700_000_000_000;
const FRAME_MS = 1000 / 30;
const CHECKPOINT_EVERY = 60;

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
  return {
    id,
    kind: 'main',
    roomId,
    name: id,
    look: 'f',
    role: 'Agente principal',
    sessionId: `s-${id}`,
    account: '.claude',
    status,
    recent: [],
    tasks: [{ status: 'pending' }, { status: 'completed' }] as unknown as AgentInfo['tasks'],
    startedAt: T0,
    lastEventAt: T0,
    statusSince: T0,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: id.length * 1234567 + id.charCodeAt(0),
    ...extra,
  };
}

function snap(rooms: RoomInfo[], agents: AgentInfo[], rev: number, now: number): OfficeSnapshot {
  return {
    rev,
    serverTime: now,
    rooms,
    agents,
    accounts: [{ id: '.claude', short: 'C', name: 'Conta C', color: '#f08a3c', configDir: '~/.claude', sessions: 1, usageStatus: 'ok' }],
    meta: { demo: true, sources: [], startedAt: T0, version: 't' },
  };
}

/** FNV-1a over a string. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Everything observable about the simulation, serialised. */
function stateOf(sim: Sim): string {
  const chars = [...sim.people()].map((c) => [
    c.id,
    r2(c.x),
    r2(c.y),
    c.tx,
    c.ty,
    c.dir,
    c.pose,
    c.mode,
    c.icon,
    c.atSpot,
    c.homeSpot,
    c.seated,
    r2(c.alpha),
    c.inside,
    c.gone,
    c.leaving,
    c.step?.t,
    c.queue.map((s) => s.t).join(','),
  ]);
  const rooms = [...sim.rooms.values()].map((r) => [
    r.id,
    r.slot,
    r.phase,
    r.lightOn,
    r.ghost,
    r2(r.light(sim.now)),
    r.accounts.join(),
    r.board.length,
  ]);
  const elev = sim.elevators.map((e) => [e.index, r2(e.door), e.load]);
  const fx = sim.effects.map((e) => [e.kind, e.charId, e.at]);
  return JSON.stringify([chars, rooms, elev, fx, sim.layoutVersion, [...sim.stallBusy].sort(), [...sim.machineUntil.keys()].sort()]);
}

/** Runs the scripted scenario and returns one fingerprint per checkpoint. */
function scenario(): string[] {
  const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'lively' }), null);
  const out: string[] = [];
  let now = T0;
  let frame = 0;
  const advance = (seconds: number): void => {
    const steps = Math.round(seconds * 30);
    for (let i = 0; i < steps; i++) {
      now += FRAME_MS;
      sim.update(1 / 30, now);
      frame++;
      if (frame % CHECKPOINT_EVERY === 0) out.push(fnv(stateOf(sim)));
    }
  };
  const mark = (): void => void out.push(fnv(stateOf(sim)));
  const rooms = [room('/a', 0), room('/b', 1), room('/c', 2)];
  const base = [
    agent('ana', '/a', 'working'),
    agent('bia', '/a', 'waiting', { waitingFor: 'x' }),
    agent('caio', '/b', 'idle', { statusSince: T0 - 300_000 }),
    agent('dani', '/b', 'idle', { statusSince: T0 - 120_000 }),
    agent('edu', '/c', 'working'),
    agent('fabi', '/c', 'idle', { statusSince: T0 - 600_000 }),
    agent('gui', '/c', 'idle', { statusSince: T0 - 100_000 }),
  ];
  sim.applySnapshot(snap(rooms, base, 1, now), now);
  mark();
  advance(40);
  const sub = agent('sub1', '/a', 'working', { kind: 'sub', parentId: 'ana', seed: 4242 });
  const withDelegate = base.map((a) =>
    a.id === 'ana' ? { ...a, activity: { id: 'act1', kind: 'delegate' } as unknown as AgentInfo['activity'] } : a,
  );
  sim.applySnapshot(snap([...rooms, room('/d', 3)], [...withDelegate, sub, agent('hugo', '/d', 'working')], 2, now), now);
  mark();
  advance(30);
  const doneSub = { ...sub, status: 'done' as const };
  const finished = withDelegate.map((a) =>
    a.id === 'edu' ? { ...a, activity: { id: 'act2', kind: 'done' } as unknown as AgentInfo['activity'] } : a,
  );
  sim.applySnapshot(snap([...rooms, room('/d', 3)], [...finished, doneSub, agent('hugo', '/d', 'working')], 3, now), now);
  advance(25);
  sim.setDismissed(['dani']);
  advance(20);
  sim.setDismissed([]);
  advance(10);
  // room /a closes: gap, the farthest room moves in after the compact delay
  const shrunk = finished
    .filter((a) => a.roomId !== '/a')
    .map((a) => (a.id === 'caio' ? { ...a, status: 'working' as const, statusSince: now } : a));
  sim.applySnapshot(snap([room('/b', 1), room('/c', 2), room('/d', 3)], [...shrunk, agent('hugo', '/d', 'working')], 4, now), now);
  advance(120);
  mark();
  sim.forcedOffline.add('gui');
  sim.reapply(now);
  advance(30);
  sim.fastForward(now);
  mark();
  advance(40);
  sim.applySnapshot(snap([room('/b', 1), room('/c', 2)], [], 5, now), now);
  advance(60);
  mark();
  return out;
}

/** Visit scenario: a visitor arrives, walks, and leaves through the elevator. */
function visitScenario(): string[] {
  const sim = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'calm' }), null, { visit: true });
  const out: string[] = [];
  let now = T0;
  const advance = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 30); i++) {
      now += FRAME_MS;
      sim.update(1 / 30, now);
      if (i % CHECKPOINT_EVERY === 0) out.push(fnv(stateOf(sim)));
    }
  };
  sim.visitLight = 'discreet';
  sim.applySnapshot(
    snap(
      [room('/a', 0), room('/b', 1)],
      [agent('ana', '/a', 'working'), agent('caio', '/b', 'idle', { statusSince: T0 - 400_000 })],
      1,
      now,
    ),
    now,
  );
  sim.setVisitor(visitorInfo({ name: 'eu', look: 'm' }, now), now);
  advance(12);
  const spot = sim.spots.ofKind('elevator')[0];
  sim.visitorWalkTo(spot.tx + 6, spot.ty + 4, true);
  advance(10);
  sim.visitorIntent = { dx: 1, dy: 0, run: false };
  advance(3);
  sim.visitorIntent = { dx: 0, dy: 0, run: false };
  sim.visitLight = 'away';
  sim.applyVisitLight(now);
  advance(2);
  sim.visitorWalkTo(spot.tx, spot.ty + 1);
  advance(10);
  sim.visitorExit(() => out.push('exit'));
  advance(8);
  out.push(fnv(stateOf(sim)));
  return out;
}

interface GoldenFile {
  main: string[];
  visit: string[];
}

describe('office simulation: golden fingerprints', () => {
  const current: GoldenFile = { main: scenario(), visit: visitScenario() };

  it('is deterministic between runs', () => {
    expect(scenario()).toEqual(current.main);
    expect(visitScenario()).toEqual(current.visit);
  });

  it('has not changed the behaviour of the simulation', () => {
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  });
});
