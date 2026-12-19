// Regression net for the "Meu dia" panel: the panel is built, loaded from a stubbed API and driven (legend, tables, tips, day and
// source pickers) on a fake DOM with a fixed clock, and the resulting tree (tags, classes, attributes, text, listeners and the
// ORDER of the children) is compared with ui-dom.golden/daystats.txt. A refactor must leave it untouched. When the markup is
// changed ON PURPOSE, rewrite it and review the diff:
//
//   npx vitest run client/src/ui/daystats.golden.test.ts -u
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AccountDayStats,
  DayStats,
  DayStatsResponse,
  HourDayStats,
  RoomDayStats,
  StatsDaysResponse,
  StatusMs,
  WaitDayStats,
} from '../../../../shared/daystats.module';
import { setLocale } from '../../../../shared/i18n.module';
import type { AccountInfo } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { DayPanel } from './daystats.component';
import { FakeElement, installFakeDom, serializeTree } from '../fake/part-dom.test';

// Before the imports: the formatters the UI uses read the time zone when their module loads.
vi.hoisted(() => {
  process.env.TZ = 'UTC';
});
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY_START = Date.UTC(2026, 9, 8);
const NOW = DAY_START + 15 * HOUR;
const GOLDEN = './ui-dom.golden';

const ms = (patch: Partial<StatusMs> = {}): StatusMs => ({ waiting: 0, working: 0, idle: 0, shell: 0, ...patch });
const counts = (patch: Partial<DayStats['totals']['counts']> = {}) => ({
  prompts: 0,
  toolCalls: 0,
  tasksDone: 0,
  tokensIn: 0,
  tokensOut: 0,
  costUSD: 0,
  ...patch,
});
const totals = (patch: Partial<RoomDayStats> = {}) => ({
  ms: ms(),
  counts: counts(),
  sessions: 0,
  subagents: 0,
  waits: 0,
  longestWaitMs: 0,
  ...patch,
});

const HOURS: HourDayStats[] = Array.from({ length: 24 }, (_, hour) => ({
  t: DAY_START + hour * HOUR,
  hour,
  ms:
    hour >= 9 && hour <= 15
      ? ms({ waiting: (hour % 4) * 6 * MIN, working: 20 * MIN + hour * MIN, idle: (hour % 3) * 5 * MIN, shell: hour === 11 ? 12 * MIN : 0 })
      : ms(),
}));

const ROOMS: RoomDayStats[] = [
  { id: '/p/loja', name: 'loja', ...totals({ ms: ms({ waiting: 40 * MIN, working: 3 * HOUR, idle: 20 * MIN }) }) },
  { id: '/p/api', name: 'api', ...totals({ ms: ms({ working: 90 * MIN, shell: 10 * MIN }) }) },
];

const ACCOUNTS: AccountDayStats[] = [
  {
    id: '.claude',
    name: 'Conta C',
    short: 'C',
    color: 'var(--primary)',
    ...totals({
      ms: ms({ working: 3 * HOUR, waiting: 30 * MIN }),
      counts: counts({ tokensIn: 120_000, tokensOut: 30_000, costUSD: 4.25 }),
      sessions: 3,
      subagents: 2,
    }),
  },
  {
    id: '.codex',
    name: 'Codex',
    short: 'X',
    color: 'var(--chart-2)',
    ...totals({
      ms: ms({ working: 90 * MIN, waiting: 10 * MIN }),
      counts: counts({ tokensIn: 2_500_000, tokensOut: 100_000 }),
      sessions: 1,
    }),
  },
  { id: '.gone', name: 'Saiu', short: 'S', color: 'var(--chart-3)', ...totals({ counts: counts({ tokensIn: 5 }), sessions: 1 }) },
];

const WAITS: WaitDayStats[] = [
  {
    agentId: 'a1',
    agentName: 'Marina',
    roomId: '/p/loja',
    roomName: 'loja',
    account: '.claude',
    start: DAY_START + 14 * HOUR,
    end: NOW,
    ms: 60 * MIN,
    reason: 'aprovar Bash',
    ongoing: true,
  },
  {
    agentId: 'a2',
    agentName: 'Bruno',
    roomId: '/p/api',
    roomName: 'api',
    account: '.codex',
    start: DAY_START + 10 * HOUR,
    end: DAY_START + 10 * HOUR + 25 * MIN,
    ms: 25 * MIN,
  },
  {
    agentId: 'a3',
    agentName: 'Caio',
    roomId: '/p/api',
    roomName: 'api',
    account: '.old',
    start: DAY_START + 9 * HOUR,
    end: DAY_START + 9 * HOUR + 2 * MIN,
    ms: 2 * MIN,
  },
];

function dayStats(day: string, patch: Partial<DayStats> = {}): DayStats {
  return {
    day,
    tz: 'UTC',
    start: DAY_START,
    end: DAY_START + 24 * HOUR,
    totals: {
      ...totals({
        ms: ms({ waiting: 70 * MIN, working: 4.5 * HOUR, idle: 20 * MIN, shell: 10 * MIN }),
        counts: counts({ prompts: 14, toolCalls: 84, tasksDone: 6, tokensIn: 2_620_000, tokensOut: 130_000, costUSD: 4.25 }),
        sessions: 4,
        subagents: 2,
        waits: 3,
        longestWaitMs: 60 * MIN,
      }),
      waitWallMs: 50 * MIN,
    },
    rooms: ROOMS,
    accounts: ACCOUNTS,
    hours: HOURS,
    waits: WAITS,
    ...patch,
  };
}

const EMPTY_STATS = dayStats('2026-10-08', {
  totals: { ...totals(), waitWallMs: 0 },
  rooms: [],
  accounts: [],
  hours: HOURS.map((hour) => ({ ...hour, ms: ms() })),
  waits: [],
});

function response(stats: DayStats, patch: Partial<DayStatsResponse> = {}): DayStatsResponse {
  return { source: 'real', demoAvailable: true, today: '2026-10-08', serverTime: NOW, stats, ...patch };
}

const DAYS: StatsDaysResponse = {
  tz: 'UTC',
  today: '2026-10-08',
  days: ['2026-10-08', '2026-10-07', '2026-10-01'],
  demoAvailable: true,
  demoDays: ['2026-10-08', '2026-10-06'],
};

const CLAUDE: AccountInfo = {
  id: '.claude',
  short: 'C',
  name: 'Conta C',
  color: 'var(--primary)',
  configDir: '',
  sessions: 1,
  usageStatus: 'disabled',
};

interface Harness {
  ctx: UiContext;
  calls: string[];
  button: FakeElement;
  requests: string[];
}

/** Stubs `fetch` with the replies of `routes` (a function per path prefix) and builds the context. */
function harness(routes: { days?: () => unknown; day?: (url: string) => unknown }, narrow = false): Harness {
  const calls: string[] = [];
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    const body = url.startsWith('/api/stats/days') ? routes.days?.() : routes.day?.(url);
    if (body === undefined) throw new Error('offline');
    return { ok: true, status: 200, json: async () => body };
  });
  const ctx = {
    store: { mock: false, snapshot: { meta: { demo: false } } },
    account: (id: string) => (id === '.claude' ? CLAUDE : undefined),
    isNarrow: () => narrow,
    announce: (text: string) => calls.push(`announce ${text}`),
  } as unknown as UiContext;
  return { ctx, calls, button: new FakeElement('button'), requests };
}

const dump = (node: unknown) => serializeTree(node as FakeElement);

/** Lets the pending promises (the loads) settle. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

function byText(root: FakeElement, selector: string, text: string): FakeElement {
  const found = root.querySelectorAll(selector).find((el) => el.textContent === text);
  if (!found) throw new Error(`no ${selector} with text ${text}`);
  return found;
}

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

describe('"Meu dia" panel', () => {
  it('loads a full day, then reacts to the legend, the tables and the tips', async () => {
    const env = harness({ days: () => DAYS, day: () => response(dayStats('2026-10-08')) });
    const panel = new DayPanel(env.ctx, env.button as unknown as HTMLElement);
    const root = panel.el as unknown as FakeElement;
    const initial = dump(root);
    panel.open();
    await settle();
    const loaded = dump(root);
    byText(root, 'button', 'Ocioso').fire('click');
    const withoutIdle = dump(root);
    for (const button of root.querySelectorAll('.ui-day__table-btn')) button.fire('click');
    const withTables = dump(root);
    for (const button of root.querySelectorAll('.ui-day__table-btn')) button.fire('click');
    const column = root.querySelectorAll('.ui-day__col')[10];
    column.fire('pointerenter');
    const columnTip = dump(root.querySelector('.ui-day__tip') as FakeElement);
    const bar = root.querySelector('.ui-day__bar') as FakeElement;
    bar.fire('pointerenter');
    const barTip = dump(root.querySelector('.ui-day__tip') as FakeElement);
    bar.fire('pointerleave');
    const hiddenTip = dump(root.querySelector('.ui-day__tip') as FakeElement);
    const future = root.querySelectorAll('.ui-day__col')[22];
    future.fire('focus');
    const futureTip = dump(root.querySelector('.ui-day__tip') as FakeElement);
    const sections = [initial, loaded, withoutIdle, withTables, columnTip, barTip, hiddenTip, futureTip];
    await expect(sections.join('\n=====\n')).toMatchFileSnapshot(`${GOLDEN}/daystats.txt`);
    expect(env.button.getAttribute('aria-expanded')).toBe('true');
    panel.close();
    root.fire('close');
    expect(env.button.getAttribute('aria-expanded')).toBe('false');
  });

  it('walks the day and source pickers, the empty days and a narrow screen', async () => {
    const env = harness(
      {
        days: () => DAYS,
        day: (url) => {
          if (url.includes('source=demo')) return response(dayStats('2026-10-08'), { source: 'demo' });
          if (url.includes('day=2026-10-07')) return response({ ...EMPTY_STATS, day: '2026-10-07' });
          return response(EMPTY_STATS);
        },
      },
      true,
    );
    const panel = new DayPanel(env.ctx, env.button as unknown as HTMLElement);
    const root = panel.el as unknown as FakeElement;
    panel.open();
    await settle();
    const today = dump(root);
    const select = root.querySelector('select') as FakeElement;
    select.value = '2026-10-07';
    select.fire('change');
    await settle();
    const yesterday = dump(root);
    byText(root, 'button', 'Demonstração').fire('click');
    await settle();
    const demo = dump(root);
    byText(root, 'button', 'Dados reais').fire('click');
    await settle();
    const real = dump(root);
    await expect([today, yesterday, demo, real].join('\n=====\n')).toMatchFileSnapshot(`${GOLDEN}/daystats-days.txt`);
    expect(env.requests.filter((url) => url.startsWith('/api/stats?'))).toEqual([
      '/api/stats?day=2026-10-08&tz=UTC',
      '/api/stats?day=2026-10-07&tz=UTC&source=real',
      '/api/stats?day=2026-10-08&tz=UTC&source=demo',
      '/api/stats?day=2026-10-08&tz=UTC&source=real',
    ]);
  });

  it('shows the error, retries and refreshes on its own while open on today', async () => {
    let failing = true;
    const env = harness({ days: () => DAYS, day: () => (failing ? undefined : response(dayStats('2026-10-08'))) });
    const panel = new DayPanel(env.ctx, env.button as unknown as HTMLElement);
    const root = panel.el as unknown as FakeElement;
    panel.open();
    await settle();
    const failed = dump(root);
    failing = false;
    (root.querySelector('.ui-link-btn') as FakeElement).fire('click');
    await settle();
    const recovered = dump(root);
    const before = env.requests.length;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(env.requests.length).toBeGreaterThan(before);
    expect(env.calls).toEqual(['announce Não foi possível carregar as estatísticas do dia.']);
    await expect([failed, recovered].join('\n=====\n')).toMatchFileSnapshot(`${GOLDEN}/daystats-error.txt`);
    panel.toggle();
    expect(panel.isOpen).toBe(false);
  });
});
