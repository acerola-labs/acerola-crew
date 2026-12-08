// How a demo simulation is created and opened: the seeded generators, the accounts and their fake usage, and the lively
// office that already exists when the demo starts. The order of the draws is part of the contract (simulator.golden.test.ts).
import { hash32, mulberry32 } from '../hash.util';
import { RoomEffects } from '../github.module';
import { tr } from '../i18n.module';
import {
  DEMO_ACCOUNTS,
  DEMO_CODEX_ACCOUNT,
  HOUR,
  MERGED_ACCOUNTS,
  MERGED_CODEX_ACCOUNT,
  MINUTE,
} from './simulator-config.data';
import { randomMs } from './simulator-core.util';
import { startBackgroundShells } from './simulator-shells.module';
import { spawnSession } from './simulator-spawn.module';
import type { DemoAccount, DemoOptions, SimState, UsageCounters } from './simulator.type';

const DEFAULT_SESSIONS = 4;
/** XOR salts that derive the GitHub and Codex generators from the seed. */
const GITHUB_SEED_SALT = 0x6a09e667;
const CODEX_SEED_SALT = 0x3c6ef372;

/** The Claude Code accounts of the demo; with a prefix (mixed with real data) they get their own look and ids. */
function claudeAccounts(prefix: string): DemoAccount[] {
  if (!prefix) return DEMO_ACCOUNTS;
  return DEMO_ACCOUNTS.map((account, i) => ({ ...account, ...MERGED_ACCOUNTS[i], id: `${prefix}${account.id}`, configDir: tr('(demonstração)') }));
}

/** The Codex account of the demo; with a prefix it gets its own look and id. */
function codexAccountFor(prefix: string): DemoAccount {
  if (!prefix) return DEMO_CODEX_ACCOUNT;
  return { ...DEMO_CODEX_ACCOUNT, ...MERGED_CODEX_ACCOUNT, id: `${prefix}${DEMO_CODEX_ACCOUNT.id}`, configDir: tr('(demonstração)') };
}

/** The fake usage of the Claude Code accounts at the start (each account resets a bit later than the previous one). */
function initialClaudeUsage(state: SimState, now: number): void {
  state.accounts.forEach((account, i) =>
    state.usage.set(account.id, {
      five: 12 + state.rng() * 30,
      week: 20 + state.rng() * 35,
      fiveReset: now + (1.5 + i * 1.7) * HOUR,
      weekReset: now + (2 + i * 2.5) * 24 * HOUR,
    }),
  );
}

/** The Codex numbers from before the office opened (the last session ran a few minutes ago). */
function initialCodexUsage(state: SimState, now: number): void {
  const usage: UsageCounters = {
    five: 30 + state.codexRng() * 40,
    week: 25 + state.codexRng() * 45,
    fiveReset: now + (0.8 + state.codexRng() * 3) * HOUR,
    weekReset: now + (1 + state.codexRng() * 5) * 24 * HOUR,
  };
  state.usage.set(state.codexAccount.id, usage);
  state.codexFetchedAt = now - (4 + state.codexRng() * 20) * MINUTE;
  state.noQuotaFrom = now + ((6 + state.codexRng() * 6) * MINUTE) / state.speed;
  state.noQuotaUntil = state.noQuotaFrom + ((2 + state.codexRng() * 2) * MINUTE) / state.speed;
}

/** The fake GitHub events generator and its first schedule: soon (for the screenshots), then every 35–80 s. */
function gitHubSchedule(seed: number, speed: number, now: number): Pick<SimState, 'ghRng' | 'nextGitHubAt' | 'prSeq'> {
  const ghRng = mulberry32((seed ^ GITHUB_SEED_SALT) >>> 0);
  const nextGitHubAt = now + (10_000 + ghRng() * 10_000) / speed;
  return { ghRng, nextGitHubAt, prSeq: 12 + Math.floor(ghRng() * 80) };
}

/** Creates the state of a simulation (nothing is open yet; see `openOffice`). */
export function createState(options: DemoOptions, now: number): SimState {
  const seed = options.seed ?? hash32(String(now));
  const speed = options.speed ?? 1;
  const prefix = options.idPrefix ?? '';
  const state: SimState = {
    rng: mulberry32(seed),
    speed,
    target: options.sessions ?? DEFAULT_SESSIONS,
    prefix,
    tag: now.toString(36),
    accounts: claudeAccounts(prefix),
    agents: new Map(),
    rooms: new Map(),
    slotFreedAt: new Map(),
    rev: 0,
    dirty: true,
    seq: 0,
    nextSpawnAt: 0,
    startedAt: now,
    pendingFeed: [],
    pendingNotices: [],
    usage: new Map(),
    ...gitHubSchedule(seed, speed, now),
    effects: new RoomEffects(),
    codexAccount: codexAccountFor(prefix),
    codexRng: mulberry32((seed ^ CODEX_SEED_SALT) >>> 0),
    codexFetchedAt: now,
    codexNoQuotaAlways: !!options.codexNoQuota,
    noQuotaFrom: 0,
    noQuotaUntil: 0,
    codexReadNoQuota: !!options.codexNoQuota,
    mainsSpawned: 0,
  };
  initialClaudeUsage(state, now);
  initialCodexUsage(state, now);
  return state;
}

/**
 * Opens the office already lively, with someone waiting for a shell (the wait takes minutes; without this, the first one
 * would only show up after the first complete turn). The opening feed and notices are discarded.
 */
export function openOffice(state: SimState, now: number): void {
  for (let i = 0; i < state.target - 1; i++) spawnSession(state, now, true);
  const first = [...state.agents.values()].find((agent) => agent.info.kind === 'main');
  if (first) startBackgroundShells(state, first, now, true);
  state.nextSpawnAt = now + randomMs(state, 20_000, 40_000);
  state.pendingFeed = [];
  state.pendingNotices = [];
}
