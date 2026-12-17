// Regression net for the DOM the UI panels build: each component is built (and rendered) on a fake DOM with fixed inputs and
// the resulting tree (tags, classes, attributes, text, listeners and the ORDER of the children) is compared with the files in
// ui-dom.golden/. A refactor must leave them untouched. When the markup is changed ON PURPOSE, rewrite them and review the diff:
//
//   npx vitest run client/src/ui/ui-dom.golden.test.ts -u
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../../shared/i18n.module';
import type { AccountInfo, AgentInfo, Notice, OfficeSnapshot, RoomInfo } from '../../../shared/types.type';
import type { UiContext } from './context.type';
import { FakeElement, installFakeDom, runFrames, serializeTree } from './fake/part-dom.test';
import { DEFAULT_PREFS } from './prefs.module';
import { HelpDialog } from './help.component';
import { SocialSection } from './social.component';
import { ConnectionBanner, EmptyState, Splash } from './overlays.component';
import { UpdateBanner } from './update.component';
import { AboutGroup, VersionChip } from './version.component';
import { Toasts } from './toasts.component';
import { HoverTip } from './hovertip.component';
import { SoundSettingsGroup } from './settings/sound.component';
import { EnginesSettingsGroup } from './settings/engines.component';
import { Sidebar } from './sidebar/sidebar.component';
import { TopBar } from './topbar/topbar.component';
import { SettingsPopover } from './settings/settings.component';
import { HistoryPopover } from './history/history.component';
import {
  createAccountChip,
  createActivityLine,
  createProgress,
  createProviderTag,
  createRoleBadge,
  createStatusDot,
  createTaskItem,
  updateAccountChip,
  updateActivityLine,
  updateProgress,
  updateProviderTag,
  updateRoleBadge,
  updateShellActivityLine,
  updateStatusDot,
  updateTaskItem,
  wordmark,
} from './widgets.component';

// Before the imports: the formatters the UI uses read the time zone when their module loads.
vi.hoisted(() => {
  process.env.TZ = 'UTC';
});
const NOW = Date.UTC(2026, 9, 8, 15, 0, 0);
const GOLDEN = './ui-dom.golden';

const ACCOUNT: AccountInfo = {
  id: '.claude',
  short: 'C',
  name: 'Conta C',
  color: 'var(--primary)',
  configDir: '',
  sessions: 2,
  usageStatus: 'disabled',
};
const CODEX_ACCOUNT: AccountInfo = {
  id: '.codex',
  provider: 'codex',
  short: 'X',
  name: 'Codex',
  color: 'var(--chart-2)',
  configDir: '',
  sessions: 1,
  usageStatus: 'disabled',
};
const ROOM: RoomInfo = { id: '/p/loja', name: 'loja', path: '/p/loja', slot: 0, seed: 7, createdAt: 0 };

function agent(id: string, patch: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id,
    kind: 'main',
    roomId: ROOM.id,
    name: id,
    look: 'f',
    role: 'Agente principal',
    sessionId: id,
    account: '.claude',
    status: 'working',
    recent: [],
    tasks: [],
    startedAt: NOW - 600_000,
    lastEventAt: NOW - 5_000,
    statusSince: NOW - 300_000,
    seed: 3,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    activity: { id: `a-${id}`, kind: 'edit', icon: '✏️', text: 'Editando app.ts', at: NOW - 5_000 },
    ...patch,
  };
}

function snapshot(agents: AgentInfo[], rooms: RoomInfo[] = [ROOM]): OfficeSnapshot {
  return {
    rev: 1,
    serverTime: NOW,
    rooms,
    agents,
    accounts: [ACCOUNT, CODEX_ACCOUNT],
    meta: { demo: false, sources: [], startedAt: 0, version: '1.2.3', terminal: true },
  } as unknown as OfficeSnapshot;
}

interface Harness {
  ctx: UiContext;
  calls: string[];
  handlers: Map<string, (payload: unknown) => void>;
  store: Record<string, unknown>;
  hover: { fire?: (id: string | null) => void };
}

function harness(snap: OfficeSnapshot | null, patch: Record<string, unknown> = {}): Harness {
  const calls: string[] = [];
  const handlers = new Map<string, (payload: unknown) => void>();
  const hover: Harness['hover'] = {};
  const store: Record<string, unknown> = {
    snapshot: snap,
    liveSnapshot: snap,
    connection: 'open',
    mock: false,
    replaying: false,
    nextRetryAt: null,
    feed: [],
    agents: snap?.agents ?? [],
    on: (event: string, handler: (payload: unknown) => void) => handlers.set(event, handler),
    room: (id: string) => snap?.rooms.find((room) => room.id === id),
    agent: (id: string) => snap?.agents.find((a) => a.id === id),
    setDemo: async () => true,
    reconnectNow: () => calls.push('reconnectNow'),
    ...patch,
  };
  const ctx = {
    store,
    root: new FakeElement('div'),
    prefs: { ...DEFAULT_PREFS },
    dismissed: new Set<string>(),
    world: {
      onHover: (fn: (id: string | null) => void) => (hover.fire = fn),
      screenPositionOf: () => null,
      social: () => null,
      onSound: () => {},
      onSocialEvent: () => {},
    },
    now: () => NOW,
    account: (id: string) => [ACCOUNT, CODEX_ACCOUNT].find((a) => a.id === id),
    agent: (id: string) => snap?.agents.find((a) => a.id === id),
    selection: () => null,
    select: (sel: unknown) => calls.push(`select ${JSON.stringify(sel)}`),
    invalidate: () => calls.push('invalidate'),
    togglePanel: (name: string) => calls.push(`togglePanel ${name}`),
    isPanelOpen: () => true,
    isNarrow: () => false,
    announce: (text: string) => calls.push(`announce ${text}`),
    updatePrefs: (p: unknown) => calls.push(`updatePrefs ${JSON.stringify(p)}`),
    restoreDismissed: () => calls.push('restoreDismissed'),
    openAbout: () => calls.push('openAbout'),
  } as unknown as UiContext;
  return { ctx, calls, handlers, store, hover };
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

describe('widgets', () => {
  it('builds and updates every piece', async () => {
    const chip = createAccountChip('md');
    updateAccountChip(chip, ACCOUNT);
    const codexChip = createAccountChip();
    updateAccountChip(codexChip, undefined, '.codex', 'codex');
    const dot = createStatusDot();
    updateStatusDot(dot, 'waiting');
    const badge = createRoleBadge();
    updateRoleBadge(badge, { kind: 'sub', role: 'Explore', background: true });
    const tag = createProviderTag('ui-prov--xs');
    updateProviderTag(tag, 'codex');
    const progress = createProgress('Progresso');
    updateProgress(progress, 2, 4, 1);
    const tasks = ['completed', 'in_progress', 'pending'].map((status) => {
      const li = createTaskItem();
      updateTaskItem(
        li,
        { id: status, title: `Tarefa ${status}`, activeForm: 'Fazendo', status } as never,
        status === 'pending' ? 'Ana' : undefined,
      );
      return li;
    });
    const line = createActivityLine();
    updateActivityLine(line, { id: 'x', kind: 'other', icon: '✅', text: 'Terminou', detail: 'ok', at: 0 } as never);
    const shellLine = createActivityLine();
    updateShellActivityLine(
      shellLine,
      {
        since: NOW - 90_000,
        jobs: [{ id: 'j1' }, { id: 'j2' }],
        foreground: false,
        main: { label: 'npm test', command: 'npm test -- --run' },
      } as never,
      NOW,
    );
    const empty = createActivityLine();
    updateActivityLine(empty, undefined);
    const all = [chip, codexChip, dot, badge, tag, progress, ...tasks, line, shellLine, empty, wordmark()];
    await expect(all.map(dump).join('\n---\n')).toMatchFileSnapshot(`${GOLDEN}/widgets.txt`);
  });
});

describe('help dialog', () => {
  it('builds the whole dialog and opens a section', async () => {
    const help = new HelpDialog();
    help.open('codex');
    runFrames();
    await expect(dump(help.el)).toMatchFileSnapshot(`${GOLDEN}/help.txt`);
  });
});

describe('social section', () => {
  it('renders the wallet, traits, bonds and ledger', async () => {
    const { ctx } = harness(snapshot([agent('ana')]));
    (ctx.world as unknown as Record<string, unknown>).social = () => ({
      coins: 120,
      wins: 3,
      losses: 1,
      earned: 40,
      doing: 'Jogando pingue-pongue',
      catchphrase: 'Bora!',
      traits: [{ label: 'Competitiva', emoji: '🏆', desc: 'Adora ganhar' }],
      bonds: [
        { id: 'bia', kind: 'amizade', name: 'Bia' },
        { id: 'caio', kind: 'rivalidade', name: 'Caio', record: [2, 1] },
      ],
      ledger: [
        { at: NOW - 60_000, delta: 10, text: 'Tarefa concluída', icon: '✅' },
        { at: NOW - 3_600_000, delta: -5, text: 'Aposta perdida', icon: '🎲' },
      ],
    });
    const social = new SocialSection(ctx);
    const before = dump(social.el);
    social.render('ana', NOW);
    await expect(`${before}\n=====\n${dump(social.el)}`).toMatchFileSnapshot(`${GOLDEN}/social.txt`);
  });
});

describe('overlays', () => {
  it('splash, empty state and connection banner', async () => {
    const { ctx, store } = harness(null, { connection: 'connecting' });
    const splash = new Splash(ctx);
    splash.render();
    const parts = [dump(splash.el)];
    const emptyCtx = harness(snapshot([], []));
    const empty = new EmptyState(emptyCtx.ctx);
    empty.render();
    parts.push(dump(empty.el));
    const banner = new ConnectionBanner(ctx);
    banner.render();
    vi.advanceTimersByTime(9_000);
    store.connection = 'closed';
    banner.render();
    parts.push(dump(banner.el));
    await expect(parts.join('\n---\n')).toMatchFileSnapshot(`${GOLDEN}/overlays.txt`);
  });
});

describe('update banner and version', () => {
  it('counts down, postpones and shows the version', async () => {
    const harnessed = harness(snapshot([]));
    const reload = vi.fn();
    const banner = new UpdateBanner(harnessed.store as never, reload);
    const parts = [dump(banner.el)];
    harnessed.handlers.get('update')!(undefined);
    parts.push(dump(banner.el));
    const chip = new VersionChip(harnessed.ctx);
    chip.render();
    const about = new AboutGroup(harnessed.ctx);
    about.render();
    parts.push(dump(chip.el), dump(about.el));
    await expect(parts.join('\n---\n')).toMatchFileSnapshot(`${GOLDEN}/update-version.txt`);
  });
});

describe('toasts', () => {
  it('stacks, merges repeats and answers an alert', async () => {
    const waiting = agent('ana', { status: 'waiting' });
    const { ctx } = harness(snapshot([waiting]));
    const toasts = new Toasts(ctx);
    const notice = (id: string, level: Notice['level'], text: string, patch: Partial<Notice> = {}): Notice => ({
      id,
      level,
      text,
      at: NOW,
      ...patch,
    });
    toasts.push(notice('1', 'info', 'Olá'));
    toasts.push(notice('2', 'info', 'Olá', { at: NOW + 1_000 }));
    toasts.push(notice('3', 'alert', 'Ana precisa de você', { agentId: 'ana' }));
    toasts.push(notice('4', 'success', 'Pronto', { roomId: ROOM.id }));
    toasts.render();
    await expect(dump(toasts.el)).toMatchFileSnapshot(`${GOLDEN}/toasts.txt`);
  });
});

describe('hover tip', () => {
  it('shows who is under the cursor', async () => {
    const harnessed = harness(
      snapshot([agent('ana', { title: 'Corrigir o carrinho' }), agent('bia', { status: 'waiting', waitingFor: 'aprovar uma permissão' })]),
    );
    const tip = new HoverTip(harnessed.ctx);
    const parts = [dump(tip.el)];
    for (const id of ['ana', 'bia']) {
      harnessed.hover.fire!(id);
      parts.push(dump(tip.el));
    }
    await expect(parts.join('\n---\n')).toMatchFileSnapshot(`${GOLDEN}/hovertip.txt`);
  });
});

describe('settings groups', () => {
  it('sound and engines', async () => {
    const { ctx } = harness(snapshot([]));
    const sound = new SoundSettingsGroup(ctx, { preview() {} } as never);
    sound.render();
    const engines = new EnginesSettingsGroup(ctx);
    engines.render();
    await expect(`${dump(sound.el)}\n---\n${dump(engines.el)}`).toMatchFileSnapshot(`${GOLDEN}/settings-groups.txt`);
  });
});

describe('sidebar', () => {
  it('lists rooms, agents and sub-agents', async () => {
    const main = agent('ana', { shells: [] });
    const sub = agent('ana:s1', { kind: 'sub', parentId: 'ana', role: 'Explore', name: 'Explorador' });
    const other = agent('caio', { roomId: '/p/api', account: '.codex', provider: 'codex', status: 'idle' });
    const snap = snapshot([main, sub, other], [ROOM, { ...ROOM, id: '/p/api', name: 'api', path: '/p/api', slot: 1, seed: 9 }]);
    const { ctx } = harness(snap);
    const sidebar = new Sidebar(ctx);
    const before = dump(sidebar.el);
    sidebar.render();
    await expect(`${before}\n=====\n${dump(sidebar.el)}`).toMatchFileSnapshot(`${GOLDEN}/sidebar.txt`);
  });
});

describe('top bar', () => {
  it('counters, usage cards and buttons', async () => {
    const waiting = agent('bia', { status: 'waiting', waitingFor: 'aprovar uma permissão' });
    const snap = snapshot([agent('ana'), waiting]);
    const { ctx } = harness(snap);
    (ctx as unknown as Record<string, unknown>).isTimelapseOpen = () => false;
    const topbar = new TopBar(ctx);
    const before = dump(topbar.el);
    topbar.render();
    await expect(`${before}\n=====\n${dump(topbar.el)}\n=====\n${dump(ctx.root)}`).toMatchFileSnapshot(`${GOLDEN}/topbar.txt`);
  });
});

describe('settings popover', () => {
  it('builds and renders every group', async () => {
    const { ctx } = harness(snapshot([agent('ana')]));
    const settings = new SettingsPopover(ctx, { enableBrowserNotifications: async () => 'denied' } as never, { preview() {} } as never);
    const before = dump(settings.el);
    settings.render();
    await expect(`${before}\n=====\n${dump(settings.el)}`).toMatchFileSnapshot(`${GOLDEN}/settings.txt`);
  });
});

describe('history popover', () => {
  it('loads and lists the sessions of the week', async () => {
    const { ctx } = harness(snapshot([agent('ana')]));
    const sessions = [
      {
        account: '.claude',
        sessionId: 's1',
        projectDir: '-p-loja',
        project: '/p/loja',
        title: 'Corrigir o carrinho',
        firstAt: NOW - 7_200_000,
        lastAt: NOW - 3_600_000,
        size: 2_000_000,
        open: false,
      },
      { account: '.codex', provider: 'codex', sessionId: 's2', projectDir: '/p/api', lastAt: NOW - 90_000_000, size: 900, open: false },
      {
        account: '.claude',
        sessionId: 's3',
        projectDir: '-p-loja',
        project: '/p/loja',
        lastAt: NOW - 60_000,
        size: 10,
        open: true,
        agentId: 'ana',
      },
    ];
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, json: async () => ({ sessions }) }));
    vi.stubGlobal('performance', { now: () => 1_000_000 });
    const history = new HistoryPopover(ctx, { openSession() {} });
    const before = dump(history.el);
    history.toggle();
    await vi.advanceTimersByTimeAsync(10);
    await expect(`${before}\n=====\n${dump(history.el)}\n=====\n${dump(history.button)}`).toMatchFileSnapshot(`${GOLDEN}/history.txt`);
  });
});

describe('sidebar drag and drop', () => {
  it('marks the drop side and reorders the rooms', () => {
    const rooms = [ROOM, { ...ROOM, id: '/p/api', name: 'api', path: '/p/api', slot: 1, seed: 9 }];
    const snap = snapshot([agent('ana'), agent('caio', { roomId: '/p/api' })], rooms);
    const { ctx, calls } = harness(snap);
    const sidebar = new Sidebar(ctx);
    sidebar.render();
    const [first, second] = (sidebar.el as unknown as FakeElement).querySelectorAll('.ui-room__head');
    expect(first.draggable).toBe(true);
    first.fire('dragstart', { dataTransfer: null as never });
    second.fire('dragover', { clientY: 0 });
    expect(second.classList.contains('is-drop-before')).toBe(true);
    second.fire('drop', { clientY: 0 });
    first.fire('dragend');
    expect(second.classList.contains('is-drop-before')).toBe(false);
    expect(first.classList.contains('is-dragging')).toBe(false);
    expect(calls).toContain('invalidate');
  });
});
