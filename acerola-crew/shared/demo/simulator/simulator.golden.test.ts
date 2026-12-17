/// <reference types="node" />
// Regression net for the demo simulator: several seeded runs (speeds, prefixes, Codex quota option, forced permissions,
// answers, decisions, messages) are serialized tick by tick into a running hash that is compared with
// simulator.golden.json. The order in which the rng is consumed decides every output, so any drift shows up here.
// Re-record only when the demo output changes ON PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run shared/demo/simulator.golden.test.ts
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PermissionDecision } from '../../types.type';
import { DemoSimulator, type DemoOptions } from './simulator.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'simulator.golden.json');
const START = 1_700_000_000_000;
const TICK_MS = 250;

interface RunSpec {
  name: string;
  options: DemoOptions;
  ticks: number;
}

const RUNS: RunSpec[] = [
  { name: 'seed1-default', options: { seed: 1 }, ticks: 4000 },
  { name: 'seed2-fast-5', options: { seed: 2, speed: 10, sessions: 5 }, ticks: 6000 },
  { name: 'seed3-prefix', options: { seed: 3, idPrefix: 'demo:', speed: 20, sessions: 6 }, ticks: 5000 },
  { name: 'seed4-noquota', options: { seed: 4, speed: 5, codexNoQuota: true }, ticks: 5000 },
  { name: 'seed99-big', options: { seed: 99, speed: 30, sessions: 8 }, ticks: 6000 },
  { name: 'seed7-slow', options: { seed: 7, speed: 1, sessions: 3 }, ticks: 3000 },
];

const DECISIONS: PermissionDecision[] = [
  { behavior: 'allow' },
  { behavior: 'allow', forSession: true },
  { behavior: 'deny', message: 'no' },
  { behavior: 'terminal' },
  {
    behavior: 'answer',
    answers: [
      { question: 0, options: [0] },
      { question: 1, options: [0, 1] },
    ],
  },
  { behavior: 'allow', suggestion: 0 },
];

/** Drives one run, feeding every observable result into a running hash. */
function runSimulation(spec: RunSpec): { hash: string; feed: number; notices: number; changed: number } {
  const hash = createHash('sha256');
  const sim = new DemoSimulator(spec.options, START);
  hash.update(JSON.stringify(sim.snapshot(START)));
  let feed = 0;
  let notices = 0;
  let changed = 0;
  for (let step = 1; step <= spec.ticks; step++) {
    const now = START + step * TICK_MS;
    const result = sim.tick(now);
    feed += result.feed.length;
    notices += result.notices.length;
    if (result.changed) changed++;
    hash.update(JSON.stringify(result));
    if (step % 10 === 0) hash.update(JSON.stringify(sim.snapshot(now)));
    if (step % 311 === 0) hash.update(String(sim.forcePermission(now, step % 2 ? 'question' : 'permission')));
    if (step % 733 === 0) hash.update(String(sim.forcePermission(now, undefined, 'codex', step % 2 ? 'parallel' : 'blocking')));
    if (step % 509 === 0) hash.update(String(sim.forceReply(now)));
    if (step % 401 === 0) answerPending(sim, now, step, hash);
    if (step % 211 === 0) hash.update(sendMessages(sim, now));
    if (step === Math.floor(spec.ticks / 2)) sim.setSessions(2);
  }
  return { hash: hash.digest('hex'), feed, notices, changed };
}

/** Tries a decision on every pending permission of the snapshot. */
function answerPending(sim: DemoSimulator, now: number, step: number, hash: ReturnType<typeof createHash>): void {
  const pending = sim.snapshot(now).agents.filter((agent) => agent.permission);
  pending.forEach((agent, index) => {
    const decision = DECISIONS[(step + index) % DECISIONS.length];
    hash.update(String(sim.decidePermission(agent.permission!.id, decision, now)));
  });
  hash.update(String(sim.decidePermission('missing-request', { behavior: 'allow' }, now)));
}

/** Sends a message to every main agent plus an unknown id. */
function sendMessages(sim: DemoSimulator, now: number): string {
  const mains = sim.snapshot(now).agents.filter((agent) => agent.kind === 'main');
  const results = mains.map((agent) => sim.receiveMessage(agent.id, `hello ${agent.name}`, now));
  results.push(sim.receiveMessage('missing-agent', 'hello', now));
  return results.join(',');
}

describe('DemoSimulator golden', () => {
  it('matches the recorded runs', () => {
    const current: Record<string, ReturnType<typeof runSimulation>> = {};
    for (const spec of RUNS) current[spec.name] = runSimulation(spec);
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN_FILE)) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current, null, 2)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  }, 120_000);
});
