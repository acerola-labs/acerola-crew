/// <reference types="node" />
// Regression net for the terminal window (TerminalPanel) and its helpers (tabs, action buttons, interactive window).
// The panel is driven against a tiny fake DOM with fixed inputs; after every step the whole tree it produced (tag, class,
// attributes, text, order of the children) is serialized and compared with terminal-panel.golden.json. A refactor of the
// terminal must leave every snapshot untouched. When the interface is changed ON PURPOSE, regenerate the file and review it:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/ui/terminal-panel.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentInfo, RecentSession, TerminalEntry } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';

// Before the imports: the formatters the UI uses read the time zone when their module loads.
vi.hoisted(() => {
  process.env.TZ = 'UTC';
});

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'terminal-panel.golden.json');
const NOW = 1_000_000;

// ---------------------------------------------------------------- fake DOM

type Listener = (event: FakeEvent) => void;
interface FakeEvent {
  key?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
  target?: unknown;
  preventDefault(): void;
  stopPropagation(): void;
}

class FakeText {
  readonly nodeType = 3;
  parentNode: FakeElement | null = null;
  constructor(public data: string) {}
  get textContent(): string {
    return this.data;
  }
  get parentElement(): FakeElement | null {
    return this.parentNode;
  }
  get nextSibling(): FakeNode | null {
    return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null;
  }
  remove(): void {
    this.parentNode?.removeChild(this);
  }
  replaceWith(...nodes: (FakeNode | string)[]): void {
    this.parentNode?.replaceChildAt(this, nodes);
  }
}

type FakeNode = FakeText | FakeElement;

class FakeElement {
  readonly nodeType = 1;
  readonly tagName: string;
  childNodes: FakeNode[] = [];
  parentNode: FakeElement | null = null;
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
  hidden = false;
  title = '';
  tabIndex = -1;
  disabled = false;
  value = '';
  html = '';
  open = false;
  scrollTop = 0;
  scrollHeight = 0;
  clientHeight = 0;
  clientWidth = 0;
  offsetTop = 0;
  offsetHeight = 0;
  offsetParent: unknown = null;
  isConnected = true;
  style = { getPropertyValue: () => '', setProperty: () => undefined };
  private classes: string[] = [];
  private listeners = new Map<string, Listener[]>();
  classList = {
    add: (...names: string[]) => {
      for (const name of names) if (!this.classes.includes(name)) this.classes.push(name);
    },
    remove: (...names: string[]) => {
      this.classes = this.classes.filter((c) => !names.includes(c));
    },
    contains: (name: string) => this.classes.includes(name),
    toggle: (name: string, force?: boolean) => {
      const on = force ?? !this.classes.includes(name);
      if (on) this.classList.add(name);
      else this.classList.remove(name);
      return on;
    },
  };

  constructor(readonly tag: string) {
    this.tagName = tag.toUpperCase();
  }

  get className(): string {
    return this.classes.join(' ');
  }
  set className(value: string) {
    this.classes = value.split(/\s+/).filter(Boolean);
  }
  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('');
  }
  set textContent(value: string) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (value !== '') this.adopt(new FakeText(value), null);
  }
  get innerHTML(): string {
    return this.html;
  }
  set innerHTML(value: string) {
    this.html = value;
  }
  get children(): FakeElement[] {
    return this.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }
  get parentElement(): FakeElement | null {
    return this.parentNode;
  }
  get nextSibling(): FakeNode | null {
    return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null;
  }
  get type(): string {
    return this.attrs.get('type') ?? '';
  }
  set type(value: string) {
    this.attrs.set('type', value);
  }

  private adopt(node: FakeNode, before: FakeNode | null): void {
    if (node instanceof FakeElement && node.tag === '#fragment') {
      for (const child of [...node.childNodes]) this.adopt(child, before);
      node.childNodes = [];
      return;
    }
    node.parentNode?.removeChild(node);
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
  }
  private toNode(value: FakeNode | string): FakeNode {
    return typeof value === 'string' ? new FakeText(value) : value;
  }
  append(...nodes: (FakeNode | string)[]): void {
    for (const node of nodes) this.adopt(this.toNode(node), null);
  }
  prepend(...nodes: (FakeNode | string)[]): void {
    const first = this.childNodes[0] ?? null;
    for (const node of nodes) this.adopt(this.toNode(node), first);
  }
  insertBefore(node: FakeNode, before: FakeNode | null): void {
    this.adopt(node, before);
  }
  replaceChildren(...nodes: (FakeNode | string)[]): void {
    this.textContent = '';
    this.append(...nodes);
  }
  removeChild(node: FakeNode): void {
    const at = this.childNodes.indexOf(node);
    if (at >= 0) this.childNodes.splice(at, 1);
    node.parentNode = null;
  }
  replaceChild(next: FakeNode, old: FakeNode): void {
    this.replaceChildAt(old, [next]);
  }
  replaceChildAt(old: FakeNode, nodes: (FakeNode | string)[]): void {
    const marker = old.nextSibling;
    this.removeChild(old);
    for (const node of nodes) this.adopt(this.toNode(node), marker);
  }
  remove(): void {
    this.parentNode?.removeChild(this);
  }
  replaceWith(...nodes: (FakeNode | string)[]): void {
    this.parentNode?.replaceChildAt(this, nodes);
  }
  normalize(): void {
    const merged: FakeNode[] = [];
    for (const node of this.childNodes) {
      const last = merged[merged.length - 1];
      if (node instanceof FakeText && last instanceof FakeText) last.data += node.data;
      else if (!(node instanceof FakeText && node.data === '')) merged.push(node);
    }
    this.childNodes = merged;
  }
  contains(node: unknown): boolean {
    for (let cursor = node as FakeNode | null; cursor; cursor = cursor.parentNode) if (cursor === this) return true;
    return false;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  addEventListener(name: string, listener: Listener): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  fire(name: string, extra: Partial<FakeEvent> = {}): FakeEvent {
    const event: FakeEvent = {
      defaultPrevented: false,
      target: this,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {},
      ...extra,
    };
    for (const listener of this.listeners.get(name) ?? []) listener(event);
    return event;
  }
  focus(): void {
    (globalThis.document as unknown as { activeElement: unknown }).activeElement = this;
  }
  select(): void {}
  getBoundingClientRect() {
    return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const parts = selector.split(',').map((part) => part.trim());
    const matches = (el: FakeElement) =>
      parts.some((part) => (part.startsWith('.') ? el.classList.contains(part.slice(1)) : el.tag === part));
    const out: FakeElement[] = [];
    const walk = (el: FakeElement) => {
      for (const child of el.children) {
        if (matches(child)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  animate(): undefined {
    return undefined;
  }
}

class FakeWalker {
  private nodes: FakeNode[] = [];
  currentNode: FakeNode | null = null;
  constructor(
    root: FakeElement,
    private filter: { acceptNode(node: FakeNode): number },
  ) {
    const walk = (el: FakeElement) => {
      for (const child of el.childNodes) {
        const verdict = this.filter.acceptNode(child);
        if (verdict === 1) this.nodes.push(child);
        if (child instanceof FakeElement && verdict !== 2) walk(child);
      }
    };
    walk(root);
  }
  nextWalk(): boolean {
    this.currentNode = this.nodes.shift() ?? null;
    return this.currentNode !== null;
  }
}

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static readonly CLOSED = 2;
  readyState = 1;
  closed = false;
  private listeners = new Map<string, ((ev: unknown) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(name: string, listener: (ev: unknown) => void): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  emit(name: string, data?: unknown): void {
    for (const listener of this.listeners.get(name) ?? []) listener({ data: data === undefined ? undefined : JSON.stringify(data) });
  }
  close(): void {
    this.closed = true;
  }
}

function installFakeDom(): void {
  const fragment = () => new FakeElement('#fragment');
  const document = {
    activeElement: null as unknown,
    body: new FakeElement('body'),
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => new FakeText(text),
    createDocumentFragment: fragment,
    createTreeWalker: (root: FakeElement, _show: number, filter: { acceptNode(node: FakeNode): number }) => {
      const walker = new FakeWalker(root, filter);
      return {
        nextNode: () => walker.nextWalk(),
        get currentNode() {
          return walker.currentNode;
        },
      };
    },
  };
  vi.stubGlobal('document', document);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('Node', { TEXT_NODE: 3, ELEMENT_NODE: 1 });
  vi.stubGlobal('NodeFilter', { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 });
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('navigator', { platform: 'Win32', userAgent: '', clipboard: { writeText: async () => undefined } });
  vi.stubGlobal('matchMedia', undefined);
}

// ---------------------------------------------------------------- serialization

/** The whole tree under `node`: tag, classes, sorted attributes, flags, text, order of the children. */
function dump(node: FakeNode, depth = 0): string {
  const pad = '  '.repeat(depth);
  if (node instanceof FakeText) return `${pad}"${node.data}"`;
  const attrs = [...node.attrs.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`);
  const flags = [
    node.hidden ? 'hidden' : '',
    node.disabled ? 'disabled' : '',
    node.title ? `title=${node.title}` : '',
    node.tabIndex !== -1 ? `tabIndex=${node.tabIndex}` : '',
  ]
    .concat(Object.entries(node.dataset).map(([k, v]) => `data-${k}=${v}`))
    .filter(Boolean);
  const head = `${pad}<${node.tag}${node.className ? `.${node.className.split(' ').join('.')}` : ''} ${[...attrs, ...flags].join(' ')}>${node.html ? ` html:${node.html.length}` : ''}`;
  return [head, ...node.childNodes.map((child) => dump(child, depth + 1))].join('\n');
}

function find(root: FakeElement, className: string): FakeElement {
  const found = root.querySelectorAll(`.${className}`)[0];
  if (!found) throw new Error(`no element .${className}`);
  return found;
}

// ---------------------------------------------------------------- fixtures

function agent(patch: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id: 'a1',
    kind: 'main',
    roomId: 'r1',
    name: 'Marina',
    look: 'f',
    role: 'Agente principal',
    sessionId: 's1',
    account: '.claude',
    status: 'working',
    recent: [],
    tasks: [],
    startedAt: 0,
    lastEventAt: 0,
    statusSince: NOW - 90_000,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: 1,
    ...patch,
  };
}

const lines = (n: number, word = 'linha') => Array.from({ length: n }, (_, i) => `${word} ${i + 1}`).join('\n');

const FIRST_BATCH: TerminalEntry[] = [
  { kind: 'user', id: 'u1', at: 0, text: 'Olá\nmundo' },
  { kind: 'user', id: 'u2', at: 0, text: lines(30, 'prompt') },
  { kind: 'assistant', id: 'a1', at: 0, text: 'Vou ler o arquivo' },
  { kind: 'tool', id: 't1', at: 0, tool: 'Bash', title: 'Bash(npm test)', input: 'npm test --silent', inputKind: 'command' },
  { kind: 'tool', id: 't2', at: 0, tool: 'Edit', title: 'Edit(a.ts)', input: '@@ -1 +1 @@\n-a\n+b\n c\n d\n e', inputKind: 'diff' },
  { kind: 'tool', id: 't3', at: 0, tool: 'Read', title: 'Read(b.ts)' },
  { kind: 'tool', id: 't4', at: 0, tool: 'Fetch', title: 'Fetch(x)', input: '{"a":1,\n"b":2,\n"c":3}', inputKind: 'json' },
  { kind: 'thinking', id: 'k1', at: 0, text: 'pensando muito' },
  { kind: 'thinking', id: 'k2', at: 0 },
  { kind: 'system', id: 's1', at: 0, text: 'aviso de teste', level: 'warn', detail: 'detalhe do aviso' },
  { kind: 'system', id: 's2', at: 0, text: 'informação' },
  { kind: 'result', id: 'r1', at: 0, toolUseId: 't1', text: lines(10, 'saída'), error: true },
  { kind: 'result', id: 'r2', at: 0, toolUseId: 't2', text: 'ok' },
  { kind: 'result', id: 'r3', at: 0, toolUseId: 'zzz', text: 'órfão', truncated: true },
  { kind: 'result', id: 'r4', at: 0, toolUseId: 't4', text: '' },
  { kind: 'assistant', id: 'a2', at: 0, text: 'Pronto' },
];

const SECOND_BATCH: TerminalEntry[] = [
  { kind: 'result', id: 'r5', at: 0, toolUseId: 't3', text: lines(20, 'conteúdo') },
  { kind: 'user', id: 'u3', at: 0, text: 'Obrigado' },
  { kind: 'assistant', id: 'a3', at: 0, text: 'De nada' },
];

const SESSION: RecentSession = {
  account: '.claude',
  sessionId: 'sess-1',
  projectDir: '-home-proj',
  project: '/home/proj',
  title: 'Sessão antiga',
  firstAt: 1_700_000_000_000,
  lastAt: 1_700_000_100_000,
  open: false,
  provider: 'claude',
} as unknown as RecentSession;

// ---------------------------------------------------------------- scenario

interface Harness {
  agents: AgentInfo[];
  ctx: UiContext;
}

function harness(): Harness {
  const agents = [agent(), agent({ id: 'a2', name: 'Bruno', sessionId: 's2', startedAt: 5 })];
  const rooms = new Map([['r1', { id: 'r1', name: 'Sala 1', path: '/home/proj' }]]);
  const ctx = {
    prefs: { termTasksOpen: true },
    updatePrefs: () => undefined,
    invalidate: () => undefined,
    now: () => NOW,
    announce: () => undefined,
    isNarrow: () => false,
    agent: (id: string) => agents.find((a) => a.id === id),
    account: () => undefined,
    store: { snapshot: { agents, meta: {} }, room: (id: string) => rooms.get(id), mock: false },
    terminals: { open: () => undefined, interactive: () => false, interactiveEnabled: false },
  } as unknown as UiContext;
  return { agents, ctx };
}

vi.mock('../composer/composer.component', () => ({
  MessageComposer: class {
    el = document.createElement('div');
    constructor() {
      this.el.className = 'fake-composer';
    }
    render(): void {}
  },
}));
vi.mock('../reply.component', () => ({
  ReplyCard: class {
    el = document.createElement('div');
    constructor() {
      this.el.className = 'fake-reply';
    }
    render(): void {}
  },
}));
vi.mock('../movable.component', () => ({
  Movable: class {
    maximized = false;
    restore(): void {}
  },
  maximizeButton: () => {
    const button = document.createElement('button');
    button.className = 'fake-max';
    return button;
  },
}));
vi.mock('../markdown/markdown.component', () => ({
  renderMarkdown: (text: string) => {
    const span = document.createElement('span');
    span.className = 'fake-md';
    span.textContent = text;
    return span;
  },
}));

async function runScenario(): Promise<string[]> {
  const { TerminalPanel } = await import('./terminal.component');
  const { ctx, agents } = harness();
  const pty = { enabled: true } as never;
  const panel = new TerminalPanel(ctx, pty);
  const root = panel.el as unknown as FakeElement;
  const shots: string[] = [];
  const shot = (label: string) => shots.push(`## ${label}\n${dump(root)}`);
  const stream = () => FakeEventSource.instances[FakeEventSource.instances.length - 1];
  shot('constructed');

  panel.open('a1', null);
  stream().emit('open');
  stream().emit('init', { agentId: 'a1', entries: FIRST_BATCH, truncated: true });
  shot('opened with the first batch');

  for (const more of root.querySelectorAll('.ui-term__more')) more.fire('click');
  for (const exp of root.querySelectorAll('.ui-term__think')) exp.fire('click');
  shot('every collapsed block expanded');

  const scroll = find(root, 'ui-term__scroll');
  scroll.scrollHeight = 1000;
  scroll.clientHeight = 100;
  scroll.scrollTop = 0;
  scroll.fire('scroll');
  stream().emit('append', SECOND_BATCH);
  shot('append while reading above (unread)');
  find(root, 'ui-term__new').fire('click');
  shot('jumped to the end');

  const filters = root.querySelectorAll('.ui-seg__opt');
  for (const index of [1, 2, 0]) {
    filters[index].fire('click');
    shot(`filter ${index}`);
  }
  filters[0].fire('keydown', { key: 'ArrowRight' });
  shot('filter by arrow key');
  filters[1].fire('click');
  filters[0].fire('click');

  root.fire('keydown', { key: 'f', ctrlKey: true });
  const input = find(root, 'ui-term__search-input');
  input.value = 'ARQUIVO';
  input.fire('input');
  vi.advanceTimersByTime(200);
  shot('search arquivo');
  input.fire('keydown', { key: 'Enter' });
  input.fire('keydown', { key: 'Enter', shiftKey: true });
  shot('search stepped');
  input.value = 'ã';
  input.fire('input');
  vi.advanceTimersByTime(200);
  shot('search accented');
  root.fire('keydown', { key: 'Escape' });
  shot('search closed');

  agents[0].status = 'waiting';
  agents[0].waitingFor = 'permissão';
  panel.render();
  shot('waiting without permission');
  agents[0].status = 'idle';
  agents[0].tasks = [
    { id: 't1', title: 'Primeira', status: 'completed' },
    { id: 't2', title: 'Segunda', status: 'in_progress', activeForm: 'Fazendo a segunda' },
    { id: 't3', title: 'Terceira', status: 'pending' },
  ] as never;
  panel.render();
  shot('idle with tasks');
  agents[0].status = 'working';
  panel.render();
  vi.advanceTimersByTime(1000);
  shot('working, spinner running');
  agents[0].status = 'offline';
  panel.render();
  shot('offline');

  stream().readyState = FakeEventSource.CLOSED;
  stream().emit('error');
  shot('stream failed');
  panel.close();
  shot('closed');

  panel.openSession(SESSION, null);
  stream().emit('init', { agentId: '', entries: FIRST_BATCH.slice(0, 4), truncated: false });
  shot('history session');
  panel.close();
  return shots;
}

async function runPtyScenario(): Promise<string[]> {
  const { PtyPanel } = await import('../pty.component');
  const { ctx } = harness();
  const panel = new PtyPanel(ctx);
  const root = panel.el as unknown as FakeElement;
  const shots = [`## pty constructed\n${dump(root)}`];
  panel.openAgent('a1');
  shots.push(`## pty away\n${dump(root)}`);
  panel.close();
  shots.push(`## pty closed\n${dump(root)}`);
  return shots;
}

describe('terminal window: golden snapshots of the DOM it produces', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    installFakeDom();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('builds exactly the same tree, step by step', async () => {
    const current = [...(await runScenario()), ...(await runPtyScenario())];
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current, null, 1)}\n`);
      return;
    }
    const golden = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as string[];
    expect(current.length).toBe(golden.length);
    current.forEach((snapshot, index) => expect(snapshot, golden[index].split('\n')[0]).toBe(golden[index]));
  });
});
