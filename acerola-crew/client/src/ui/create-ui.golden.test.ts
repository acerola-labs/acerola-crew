// Regression net for createUI: the tree it assembles under the root (panels and their ORDER), what the keyboard shortcuts
// do (each key and its effect on the world) and the order in which the world is told about things at start-up. Rewrite
// ui-dom.golden/create-ui*.txt only when the assembly changes ON PURPOSE:
//
//   npx vitest run client/src/ui/create-ui.golden.test.ts -u
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../../shared/i18n.module';
import type { AgentInfo, OfficeSnapshot, RoomInfo } from '../../../shared/types.type';
import { createUI } from './create-ui.module';
import { FakeElement, installFakeDom, runFrames, serializeTree } from './fake/part-dom.test';

// Before the imports: the formatters the UI uses read the time zone when their module loads.
vi.hoisted(() => {
  process.env.TZ = 'UTC';
});
const NOW = Date.UTC(2026, 9, 8, 15, 0, 0);
const ROOM: RoomInfo = { id: '/p/loja', name: 'loja', path: '/p/loja', slot: 0, seed: 7, createdAt: 0 };
const KEYS = ['/', 'f', 't', 'l', 'p', 'o', 'm', '[', ']', 'Escape', 'x', '?'];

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

function snapshotOf(agents: AgentInfo[]): OfficeSnapshot {
  const accounts = [
    { id: '.claude', short: 'C', name: 'Conta C', color: 'var(--primary)', configDir: '', sessions: 2, usageStatus: 'disabled' },
  ];
  return {
    rev: 1,
    serverTime: NOW,
    rooms: [ROOM],
    agents,
    accounts,
    meta: { demo: false, sources: [], startedAt: 0, version: '1.2.3', terminal: true },
  } as unknown as OfficeSnapshot;
}

/** Builds the UI with an initial selection, presses the keys and returns the tree plus the log of what the world was told. */
function runScenario(selection: unknown, keys: string[]): string {
  const snapshot = snapshotOf([agent('ana'), agent('bia', { status: 'waiting', waitingFor: 'aprovar uma permissão' })]);
  const store = {
    snapshot,
    liveSnapshot: snapshot,
    connection: 'open',
    mock: false,
    replaying: false,
    nextRetryAt: null,
    feed: [],
    agents: snapshot.agents,
    on: () => () => {},
    room: (id: string) => snapshot.rooms.find((room) => room.id === id),
    agent: (id: string) => snapshot.agents.find((a) => a.id === id),
    setDemo: async () => true,
    reconnectNow: () => {},
    agentHistory: async () => [],
  };
  const log: string[] = [];
  const keyHandlers: ((event: unknown) => void)[] = [];
  vi.stubGlobal('addEventListener', (name: string, handler: (event: unknown) => void) => name === 'keydown' && keyHandlers.push(handler));
  const worldCall =
    (name: string) =>
    (...args: unknown[]) =>
      void log.push(`world.${name} ${JSON.stringify(args)}`);
  const world = new Proxy(
    {
      getSelection: () => selection,
      onSelect: () => {},
      onHover: () => {},
      screenPositionOf: () => null,
      getOptions: () => ({ followSelected: false }),
    } as Record<string, unknown>,
    {
      get: (target, name: string) => target[name] ?? worldCall(name),
    },
  );
  const root = new FakeElement('div');
  createUI(root as never, store as never, world as never);
  for (const key of keys) {
    const event = {
      key,
      target: new FakeElement('body'),
      defaultPrevented: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    for (const handler of keyHandlers) handler(event);
    log.push(`key ${key} prevented=${event.defaultPrevented}`);
  }
  runFrames();
  return `${serializeTree(root)}\n=====\n${log.join('\n')}`;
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

describe('createUI', () => {
  it('assembles the panels in order and routes the shortcuts with nothing selected', async () => {
    await expect(runScenario(null, KEYS)).toMatchFileSnapshot('./ui-dom.golden/create-ui.txt');
  });

  it('routes the shortcuts with an agent selected', async () => {
    await expect(runScenario({ type: 'agent', id: 'ana' }, KEYS)).toMatchFileSnapshot('./ui-dom.golden/create-ui-selected.txt');
  });
});
