// Regression net for the details drawer (agent view, room view, permission card, reply card, favorites star). A tiny fake
// DOM runs the real code with fixed inputs; after every scenario the whole drawer tree (tag, class, attributes, text, ORDER
// of the children) is serialized and compared with drawer.golden.txt. A refactor must leave it untouched. When the interface
// changes ON PURPOSE, regenerate it and review the diff:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/ui/drawer.golden.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../../../shared/i18n.module';
import type { Activity, AgentInfo, OfficeSnapshot, PermissionRequestInfo, RoomInfo } from '../../../../shared/types.type';
import { setAccess } from '../../net/access.module';
import type { UiContext } from '../context.type';
import { Drawer } from './drawer.component';
import { FakeElement, installFakeDom, serialize } from '../fake/part-dom.util';
import { expectGolden } from '../golden-file.util';

vi.mock('../../art/art.module', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../art/art.module')>();
  const fakeCanvas = (width: number, height: number) => ({ width, height, toDataURL: () => `data:png;${width}x${height}` });
  return {
    ...real,
    characterSprite: () => ({ canvas: fakeCanvas(16, 32) }),
    avatarCanvas: (seed: number, options: { scale?: number }) =>
      fakeCanvas(10 * (options.scale ?? 3), 20 * (options.scale ?? 3) + (seed % 3)),
  };
});

// Before the imports: the formatters the UI uses read the time zone when their module loads.
vi.hoisted(() => {
  process.env.TZ = 'UTC';
});
const NOW = Date.UTC(2026, 9, 8, 15, 0, 0);
const ROOM: RoomInfo = { id: '/p/loja', name: 'loja', path: '/Users/ana/loja', slot: 0, seed: 7, createdAt: 0 };

/** Minimal element helpers the drawer reads that the shared fake does not offer. */
function patchFakeElement(): void {
  const descriptor = Object.getOwnPropertyDescriptor(FakeElement.prototype, 'textContent')!;
  Object.defineProperty(FakeElement.prototype, 'textContent', {
    ...descriptor,
    set(value: string) {
      if (value === undefined) throw new Error('undefined text');
      descriptor.set!.call(this, value);
    },
  });
  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  const elementChildren = (element: FakeElement): FakeElement[] =>
    element.children.filter((child): child is FakeElement => child instanceof FakeElement);
  Object.defineProperty(proto, 'firstElementChild', {
    configurable: true,
    get() {
      return elementChildren(this as FakeElement)[0] ?? null;
    },
  });
  Object.defineProperty(proto, 'lastElementChild', {
    configurable: true,
    get() {
      return elementChildren(this as FakeElement).at(-1) ?? null;
    },
  });
  proto.querySelectorAll = function (this: FakeElement, selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (element: FakeElement): void => {
      for (const child of elementChildren(element)) {
        if (child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  };
}

function activity(patch: Partial<Activity> = {}): Activity {
  return { id: 'a1', kind: 'edit', icon: '✏️', text: 'Editando app.ts', at: NOW - 5_000, ...patch };
}

function agent(id: string, patch: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id,
    kind: 'main',
    roomId: ROOM.id,
    name: id,
    look: 'f',
    role: 'Agente principal',
    sessionId: `s-${id}`,
    account: '.claude',
    status: 'working',
    recent: [activity(), activity({ id: 'a0', kind: 'read', icon: '📖', text: 'Lendo index.ts', at: NOW - 60_000 })],
    tasks: [
      { id: 't1', title: 'Escrever testes', status: 'completed' },
      { id: 't2', title: 'Rodar o build', status: 'in_progress', activeForm: 'Rodando o build' },
    ],
    startedAt: NOW - 600_000,
    lastEventAt: NOW - 5_000,
    statusSince: NOW - 300_000,
    seed: 3,
    stats: { toolCalls: 12, tokensIn: 1500, tokensOut: 800, subagents: 1, costUSD: 0.42, linesAdded: 10, linesRemoved: 3 },
    activity: activity(),
    model: 'claude-opus-4-1',
    gitBranch: 'develop',
    permissionMode: 'default',
    ...patch,
  } as AgentInfo;
}

const PERMISSION: PermissionRequestInfo = {
  id: 'p1',
  tool: 'Bash',
  title: 'Bash(ls -la)',
  text: 'Listando arquivos',
  icon: '💻',
  createdAt: NOW - 20_000,
  expiresAt: NOW + 240_000,
  input: 'ls -la',
  inputKind: 'command',
  suggestions: [{ index: 0, rules: ['Bash(ls:*)'], destination: 'localSettings' }],
  plain: { risk: 'baixo', what: 'Vai listar os arquivos da pasta.', why: 'Só lê, não muda nada.', context: 'Na pasta do projeto.' },
} as PermissionRequestInfo;

const QUESTION_PERMISSION = {
  ...PERMISSION,
  id: 'p2',
  tool: 'AskUserQuestion',
  plain: undefined,
  questions: [
    {
      index: 0,
      header: 'Escolha',
      question: 'Qual banco usar?',
      multiSelect: false,
      options: [
        { index: 0, label: 'Postgres', description: 'Relacional' },
        { index: 1, label: 'SQLite' },
      ],
    },
  ],
} as unknown as PermissionRequestInfo;

/** Builds the drawer over a fixed snapshot and renders the given selection. */
function renderSelection(
  selection: { type: 'agent' | 'room'; id: string } | null,
  agents: AgentInfo[],
  opts: { liveIds?: string[]; mock?: boolean } = {},
): string {
  const accounts = [
    {
      id: '.claude',
      short: 'C',
      name: 'Conta C',
      color: 'var(--primary)',
      configDir: '',
      sessions: 2,
      usageStatus: 'disabled',
      email: 'dev@x.com',
    },
  ];
  const live = opts.liveIds ? agents.filter((candidate) => opts.liveIds!.includes(candidate.id)) : agents;
  const snapshot = {
    rev: 1,
    serverTime: NOW,
    rooms: [ROOM],
    agents: live,
    accounts,
    meta: { demo: false, sources: [], startedAt: 0, version: '1.2.3', terminal: true },
  } as unknown as OfficeSnapshot;
  const store = {
    snapshot,
    mock: opts.mock ?? false,
    replaying: false,
    feed: [{ id: 'f1', roomId: ROOM.id, agentId: 'ana', agentName: 'ana', activity: activity() }],
    room: (id: string) => snapshot.rooms.find((room) => room.id === id),
    agentHistory: async () => [],
    permissionDetail: async () => undefined,
    decidePermission: async () => undefined,
  };
  const ctx = {
    store,
    root: new FakeElement('div'),
    prefs: {},
    dismissed: new Set<string>(),
    world: { getOptions: () => ({ followSelected: false }), setOptions: () => {} },
    now: () => NOW,
    account: (id: string) => accounts.find((account) => account.id === id),
    agent: (id: string) => live.find((candidate) => candidate.id === id),
    selection: () => selection,
    select: () => {},
    focusSelection: () => {},
    dismissAgent: () => {},
    invalidate: () => {},
    announce: () => {},
    isNarrow: () => false,
    renameRoom: () => {},
  } as unknown as UiContext;
  const terminal = { agentId: null, toggle: () => {} };
  const pty = { enabled: false, newSession: async () => {} };
  const drawer = new Drawer(ctx, terminal as never, pty as never);
  drawer.render();
  return serialize(drawer.el as never);
}

beforeEach(() => {
  installFakeDom();
  patchFakeElement();
  setLocale('pt-BR');
  setAccess({ local: true, permissions: true, messages: true, terminal: true, spawn: false });
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('drawer', () => {
  it('records every view of the drawer', () => {
    const subagent = agent('sub1', { kind: 'sub', parentId: 'ana', role: 'Subagente', status: 'working' });
    const outputs: string[] = [];
    const add = (name: string, html: string): number => outputs.push(`### ${name}\n${html}\n`);
    add('closed', renderSelection(null, [agent('ana')]));
    add('agent working', renderSelection({ type: 'agent', id: 'ana' }, [agent('ana'), subagent]));
    add('agent gone', renderSelection({ type: 'agent', id: 'ana' }, [agent('ana')], { liveIds: [] }));
    add(
      'agent waiting generic',
      renderSelection({ type: 'agent', id: 'ana' }, [agent('ana', { status: 'waiting', waitingFor: 'aprovar uma permissão' })]),
    );
    add(
      'agent waiting permission',
      renderSelection({ type: 'agent', id: 'ana' }, [agent('ana', { status: 'waiting', permission: PERMISSION })]),
    );
    add(
      'agent waiting question',
      renderSelection({ type: 'agent', id: 'ana' }, [agent('ana', { status: 'waiting', permission: QUESTION_PERMISSION })]),
    );
    add(
      'agent asking (read only)',
      renderSelection({ type: 'agent', id: 'ana' }, [
        agent('ana', {
          status: 'waiting',
          activity: activity({
            kind: 'ask',
            icon: '❓',
            text: 'Pergunta',
            questions: [
              {
                index: 0,
                header: 'H',
                question: 'Qual?',
                multiSelect: true,
                options: [
                  { index: 0, label: 'A', description: 'primeira' },
                  { index: 1, label: 'B' },
                ],
              },
            ],
            questionsHidden: 2,
          }),
        }),
      ]),
    );
    add(
      'agent codex',
      renderSelection({ type: 'agent', id: 'cod' }, [agent('cod', { provider: 'codex', account: 'codex', permissionMode: 'on-request' })]),
    );
    add(
      'agent with reply',
      renderSelection({ type: 'agent', id: 'ana' }, [
        agent('ana', {
          status: 'idle',
          reply: {
            id: 'r1',
            ask: 'Commito?',
            recap: 'Pronto.',
            options: [
              { label: 'Sim', message: 'Commita.' },
              { label: 'Abrir PR', appAction: 'pr' },
            ],
            at: NOW,
          },
        }),
      ]),
    );
    add('subagent', renderSelection({ type: 'agent', id: 'sub1' }, [agent('ana'), subagent]));
    add('room', renderSelection({ type: 'room', id: ROOM.id }, [agent('ana'), subagent, agent('bia', { status: 'waiting' })]));
    add('room gone', renderSelection({ type: 'room', id: ROOM.id }, [], { liveIds: [] }));
    expectGolden(import.meta.url, 'drawer', outputs.join('\n'));
    expect(outputs.length).toBe(12);
  });
});
