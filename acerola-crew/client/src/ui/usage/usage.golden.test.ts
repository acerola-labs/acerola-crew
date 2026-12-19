// Regression net for the usage cards of the top bar: the cards are built and updated on a fake DOM with fixed accounts and a
// fixed clock, and the resulting tree (tags, classes, attributes, text, listeners and the ORDER of the children) is compared
// with ui-dom.golden/usage-cards.txt. A refactor must leave it untouched. When the markup is changed ON PURPOSE, rewrite it
// and review the diff:
//
//   npx vitest run client/src/ui/usage.golden.test.ts -u
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../../../shared/i18n.module';
import type { AccountInfo } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { FakeElement, installFakeDom, serializeTree } from '../fake/part-dom.test';
import { UsageCards } from './usage.component';

// Before the imports: the formatters the UI uses read the time zone when their module loads.
vi.hoisted(() => {
  process.env.TZ = 'UTC';
});
const NOW = Date.UTC(2026, 9, 8, 15, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const GOLDEN = './ui-dom.golden';

const BASE = { sessions: 1, configDir: '~/.claude', color: 'var(--primary)' } as const;

const LIVE: AccountInfo = {
  ...BASE,
  id: '.claude',
  short: 'C',
  name: 'Conta C',
  email: 'ana@x.com',
  plan: 'Max',
  organization: 'Acme',
  usageStatus: 'ok',
  usage: {
    source: 'statusline',
    via: 'mod',
    fetchedAt: NOW - MIN,
    fiveHour: { utilization: 30, resetsAt: NOW + 2 * HOUR },
    sevenDay: { utilization: 85, resetsAt: NOW + 3 * DAY },
    sevenDayOpus: { utilization: 10, resetsAt: NOW + 3 * DAY },
    sevenDaySonnet: { utilization: 60, resetsAt: NOW + 3 * DAY },
  },
} as AccountInfo;

const STALE: AccountInfo = {
  ...BASE,
  id: '.claude-2',
  short: 'D',
  name: 'Conta D',
  usageStatus: 'stale',
  usage: { source: 'cache', fetchedAt: NOW - 6 * DAY, fiveHour: { utilization: 99, resetsAt: NOW - DAY }, sevenDay: { utilization: 55 } },
} as AccountInfo;

const EMPTY: AccountInfo = { ...BASE, id: '.claude-3', short: 'E', name: 'Conta E', usageStatus: 'disabled' } as AccountInfo;

const CODEX: AccountInfo = {
  ...BASE,
  id: '.codex',
  provider: 'codex',
  short: 'X',
  name: 'Codex',
  plan: 'Team',
  usageStatus: 'ok',
  usage: {
    source: 'codex',
    fetchedAt: NOW - 12 * MIN,
    windows: [
      { windowMinutes: 300, usedPercent: 40, resetsAt: NOW + HOUR },
      { windowMinutes: 10080, usedPercent: 90, resetsAt: NOW + 2 * DAY },
      { windowMinutes: 120, usedPercent: 0 },
    ],
  },
} as AccountInfo;

const CODEX_NO_QUOTA: AccountInfo = {
  ...BASE,
  id: '.codex-b',
  provider: 'codex',
  short: 'B',
  name: 'Codex B',
  usageStatus: 'ok',
  usage: { source: 'codex', noQuota: true, fetchedAt: NOW - 3 * MIN },
} as AccountInfo;
const CODEX_EMPTY: AccountInfo = {
  ...BASE,
  id: '.codex-c',
  provider: 'codex',
  short: 'N',
  name: 'Codex N',
  usageStatus: 'disabled',
} as AccountInfo;
const OPENCODE: AccountInfo = {
  ...BASE,
  id: 'opencode',
  provider: 'opencode',
  short: 'O',
  name: 'OpenCode',
  usageStatus: 'disabled',
} as AccountInfo;

interface Harness {
  ctx: UiContext;
  calls: string[];
  accounts: AccountInfo[];
}

function harness(accounts: AccountInfo[]): Harness {
  const calls: string[] = [];
  const holder = { accounts };
  const ctx = {
    store: {
      mock: false,
      replaying: false,
      get snapshot() {
        return { accounts: holder.accounts, meta: { terminal: true } };
      },
    },
    root: new FakeElement('div'),
    now: () => NOW,
    openHelp: (section?: string) => calls.push(`openHelp ${section}`),
    renameAccount: (id: string, at: { x: number; y: number }) => calls.push(`renameAccount ${id} ${at.x},${at.y}`),
    canRenameAccount: true,
    prefs: { renamedAccounts: {} },
  } as unknown as UiContext;
  return {
    ctx,
    calls,
    get accounts() {
      return holder.accounts;
    },
    set accounts(value: AccountInfo[]) {
      holder.accounts = value;
    },
  } as Harness;
}

const dump = (node: unknown) => serializeTree(node as FakeElement);

beforeEach(() => {
  installFakeDom();
  setLocale('pt-BR');
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('usage cards', () => {
  it('builds every card state, updates in place and drops the cards that left', async () => {
    const env = harness([LIVE, STALE, EMPTY, CODEX, CODEX_NO_QUOTA, CODEX_EMPTY, OPENCODE]);
    const cards = new UsageCards(env.ctx);
    const bar = new FakeElement('header');
    bar.append(cards.el as unknown as FakeElement);
    cards.render();
    const first = dump(cards.el);
    env.accounts = [CODEX, LIVE];
    cards.render();
    const second = dump(cards.el);
    env.accounts = [];
    cards.render();
    const third = dump(cards.el);
    await expect([first, second, third].join('\n=====\n')).toMatchFileSnapshot(`${GOLDEN}/usage-cards.txt`);
  });

  it('wires the rename pencil, the "how" button and fits the row', () => {
    const env = harness([LIVE, EMPTY, CODEX_EMPTY]);
    const cards = new UsageCards(env.ctx);
    cards.render();
    const root = cards.el as unknown as FakeElement;
    const how = root.querySelectorAll('.ui-usage-card__how');
    for (const button of how) button.fire('click');
    const pencil = root.querySelector('.ui-usage-card__rename') as FakeElement;
    pencil.fire('click', { stopPropagation: () => {} } as never);
    expect(env.calls.filter((call) => call.startsWith('openHelp'))).toEqual(['openHelp usage', 'openHelp usage', 'openHelp codex']);
    expect(env.calls.some((call) => call.startsWith('renameAccount'))).toBe(true);
  });
});
