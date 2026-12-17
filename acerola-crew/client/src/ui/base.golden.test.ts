/// <reference types="node" />
// Regression net for the DOM base of the UI (dom.component, appearance fields, character styles/editor, avatar, rows, icons).
// A tiny fake DOM runs the real code, every scenario is serialized to text and compared with ui-base.golden.json. A refactor
// must leave all of it untouched. When the output changes ON PURPOSE, regenerate and review the diff:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/ui/ui-base.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AgentInfo } from '../../../shared/types.type';
import { setAccess } from '../net/access.module';

vi.mock('../art/art.module', async (importOriginal) => {
  const real = await importOriginal<typeof import('../art/art.module')>();
  const fakeCanvas = (width: number, height: number) => ({ width, height, toDataURL: () => `data:png;${width}x${height}` });
  return {
    ...real,
    characterSprite: () => ({ canvas: fakeCanvas(16, 32) }),
    avatarCanvas: (seed: number, opts: { scale?: number }) => fakeCanvas(10 * (opts.scale ?? 3), 20 * (opts.scale ?? 3) + (seed % 3)),
  };
});
vi.mock('../net/styles.util', () => ({
  listStyles: async () => [
    { id: 's1', name: 'Alpha', look: 'f', seed: 11, parts: { hair: '#112233' } },
    { id: 's2', name: 'Beta', look: 'm', seed: 12, parts: {} },
  ],
  saveStyle: async (body: { name: string; look: 'f' | 'm'; seed: number; parts: object }) => ({ id: 's3', ...body }),
  deleteStyle: async () => undefined,
}));

type Kid = FakeElement | FakeText;
class FakeText {
  parentNode: FakeElement | null = null;
  constructor(public data: string) {}
  remove(): void {
    this.parentNode?.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }
}

const attrOf = (el: FakeElement, name: string): string | null => el.attrs.get(name) ?? null;

function matchesCompound(el: FakeElement, compound: string): boolean {
  const tag = /^[a-z0-9]+/.exec(compound)?.[0];
  if (tag && el.tag !== tag) return false;
  for (const cls of compound.match(/\.[\w-]+/g) ?? []) if (!el.className.split(' ').includes(cls.slice(1))) return false;
  for (const m of compound.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    const own = m[1] === 'open' ? ((el as unknown as { open?: boolean }).open ? '' : null) : attrOf(el, m[1]);
    if (own === null || (m[2] !== undefined && own !== m[2])) return false;
  }
  return true;
}

class FakeElement {
  children: Kid[] = [];
  parentNode: FakeElement | null = null;
  className = '';
  hidden = false;
  title = '';
  innerHTML = '';
  tabIndex = -1;
  value = '';
  attrs = new Map<string, string>();
  handlers = new Map<string, { cb: (ev: unknown) => void; once: boolean }[]>();
  dataset: Record<string, string> = {};
  styleMap = new Map<string, string>();
  canvasCalls: string[] = [];
  classList = {
    contains: (name: string) => this.className.split(' ').includes(name),
    add: (name: string) => {
      if (!this.classList.contains(name)) this.className = `${this.className} ${name}`.trim();
    },
    remove: (name: string) => {
      this.className = this.className
        .split(' ')
        .filter((c) => c && c !== name)
        .join(' ');
    },
    toggle: (name: string, force?: boolean) => {
      const on = force ?? !this.classList.contains(name);
      if (on) this.classList.add(name);
      else this.classList.remove(name);
      return on;
    },
  };
  style = {
    getPropertyValue: (name: string) => this.styleMap.get(name) ?? '',
    setProperty: (name: string, value: string) => void this.styleMap.set(name, value),
  };
  constructor(readonly tag: string) {}
  get isConnected(): boolean {
    return true;
  }
  get offsetHeight(): number {
    return 24;
  }
  get firstChild(): Kid | null {
    return this.children[0] ?? null;
  }
  get nextSibling(): Kid | null {
    return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1] ?? null;
  }
  get textContent(): string {
    return this.children.map((c) => (c instanceof FakeText ? c.data : c.textContent)).join('');
  }
  set textContent(value: string) {
    for (const c of this.children) c.parentNode = null;
    this.children = value === '' ? [] : [this.adopt(new FakeText(value))];
  }
  private adopt<T extends Kid>(child: T): T {
    child.remove();
    child.parentNode = this;
    return child;
  }
  append(...nodes: (Kid | string)[]): void {
    for (const node of nodes) this.children.push(this.adopt(typeof node === 'string' ? new FakeText(node) : node));
  }
  replaceChildren(...nodes: Kid[]): void {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  insertBefore(child: Kid, ref: Kid | null): void {
    this.adopt(child);
    this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, child);
  }
  remove(): void {
    this.parentNode?.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  getAttribute(name: string): string | null {
    return attrOf(this, name);
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  addEventListener(name: string, cb: (ev: unknown) => void, opts?: { once?: boolean }): void {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), { cb, once: !!opts?.once }]);
  }
  fire(name: string, ev: object = {}): void {
    const event = { type: name, target: this, preventDefault: () => {}, stopPropagation: () => {}, ...ev };
    for (const h of [...(this.handlers.get(name) ?? [])]) {
      if (h.once)
        this.handlers.set(
          name,
          (this.handlers.get(name) ?? []).filter((x) => x !== h),
        );
      h.cb(event);
    }
  }
  click(): void {
    this.fire('click');
  }
  descendants(): FakeElement[] {
    const out: FakeElement[] = [];
    for (const c of this.children) if (c instanceof FakeElement) out.push(c, ...c.descendants());
    return out;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const parts = selector.trim().split(/\s+/);
    return this.descendants().filter((el) => {
      let cur: FakeElement | null = el;
      for (let i = parts.length - 1; i >= 0; i--) {
        while (cur && !matchesCompound(cur, parts[i])) {
          if (i === parts.length - 1) return false;
          cur = cur.parentNode;
        }
        if (!cur) return false;
        if (i > 0) cur = cur.parentNode;
      }
      return true;
    });
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  closest(selector: string): FakeElement | null {
    for (let cur: FakeElement | null = this; cur; cur = cur.parentNode) if (matchesCompound(cur, selector)) return cur;
    return null;
  }
  focus(): void {
    log.push(`focus ${this.tag}.${this.className}`);
  }
  select(): void {
    log.push(`select ${this.tag}.${this.className}`);
  }
  scrollBy(opts: object): void {
    log.push(`scrollBy ${JSON.stringify(opts)}`);
  }
  showModal(): void {
    (this as unknown as { open: boolean }).open = true;
  }
  close(): void {
    (this as unknown as { open: boolean }).open = false;
  }
  getContext(): object {
    const calls = this.canvasCalls;
    return {
      imageSmoothingEnabled: true,
      clearRect: (...a: number[]) => calls.push(`clearRect ${a.join(',')}`),
      drawImage: (_img: unknown, ...a: number[]) => calls.push(`drawImage ${a.join(',')}`),
    };
  }
  toDataURL(): string {
    return `data:canvas;${(this as unknown as { width: number }).width}x${(this as unknown as { height: number }).height}`;
  }
}

let log: string[] = [];
let activeElement: FakeElement | null = null;

const SKIP = new Set(['tag', 'children', 'parentNode', 'attrs', 'handlers', 'dataset', 'styleMap', 'canvasCalls', 'classList', 'style']);

/** Serializes a tree (properties, attributes, handlers and children in order) as indented text. */
function dump(node: Kid, depth = 0): string {
  const pad = '  '.repeat(depth);
  if (node instanceof FakeText) return `${pad}"${node.data}"`;
  const props = Object.entries(node)
    .filter(
      ([key, value]) =>
        !SKIP.has(key) && typeof value !== 'function' && value !== '' && value !== false && !(key === 'tabIndex' && value === -1),
    )
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`);
  const attrs = [...node.attrs].map(([key, value]) => `@${key}=${JSON.stringify(value)}`);
  const data = Object.entries(node.dataset).map(([key, value]) => `data-${key}=${JSON.stringify(value)}`);
  const style = [...node.styleMap].map(([key, value]) => `css(${key}:${value})`);
  const on = [...node.handlers].filter(([, list]) => list.length).map(([name, list]) => `on:${name}x${list.length}`);
  const calls = node.canvasCalls.length ? [`canvas[${node.canvasCalls.join(';')}]`] : [];
  const head = [`<${node.tag}>`, ...props, ...attrs, ...data, ...style, ...on, ...calls].join(' ');
  return [`${pad}${head}`, ...node.children.map((c) => dump(c, depth + 1))].join('\n');
}

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'ui-base.golden.json');
const recorded: Record<string, string> = {};
const expected: Record<string, string> = process.env.UPDATE_GOLDEN ? {} : JSON.parse(readFileSync(GOLDEN_FILE, 'utf8'));

function check(name: string, actual: string): void {
  recorded[name] = actual;
  if (!process.env.UPDATE_GOLDEN) expect(actual, name).toBe(expected[name]);
}

/** FNV-1a, enough to fingerprint a long SVG string. */
function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, '0');
}

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    body: new FakeElement('body'),
    get activeElement() {
      return activeElement;
    },
    execCommand: (cmd: string) => {
      log.push(`execCommand ${cmd}`);
      return true;
    },
  });
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('matchMedia', undefined);
  vi.stubGlobal('crypto', { getRandomValues: (a: Uint32Array) => ((a[0] = 123456), a) });
  setAccess({ local: true, permissions: true, messages: true, terminal: true, spawn: false });
});
afterAll(() => {
  vi.unstubAllGlobals();
  setAccess(null);
  if (process.env.UPDATE_GOLDEN) writeFileSync(GOLDEN_FILE, `${JSON.stringify(recorded, null, 2)}\n`);
});

function agent(over: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id: 'acc:1',
    account: '.claude',
    kind: 'main',
    roomId: 'r',
    name: 'Marina',
    look: 'f',
    role: 'Agente principal',
    sessionId: 's',
    status: 'working',
    recent: [],
    tasks: [],
    startedAt: 0,
    lastEventAt: 0,
    statusSince: 0,
    seed: 7,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    ...over,
  } as AgentInfo;
}

describe('dom.component', () => {
  it('h(), iconButton and the set* helpers', async () => {
    const { h, iconButton, setText, setAttr, setTitle, setStyleVar, setHidden, setVariant } = await import('./dom.component');
    const clicks: string[] = [];
    const child = h('i', { text: 'x' });
    const el = h(
      'div',
      {
        class: 'a b',
        text: 'hello',
        title: 'tt',
        style: 'color:red',
        role: 'note',
        tabIndex: 0,
        hidden: true,
        type: 'x',
        attrs: { 'aria-x': 1, flag: true, off: false, gone: undefined, s: 'v' },
        on: { click: () => clicks.push('c'), keydown: () => {} },
      },
      'plain',
      null,
      undefined,
      false,
      child,
      h('b'),
    );
    el.click();
    check('h-full', `${dump(el as never)}\nclicks=${clicks.join()}`);
    check(
      'h-empty',
      dump(h('p', { text: '' }, 'z') as never) + dump(h('span', { class: '', title: '', hidden: false, tabIndex: 0 }) as never),
    );
    const btn = iconButton('<svg/>', 'Label', () => clicks.push('b'), 'extra');
    const plain = iconButton('<i/>', 'Other', () => {});
    btn.click();
    const target = h('div');
    setText(target, 'one');
    setText(target, 'one');
    setAttr(target, 'data-a', 'v');
    setAttr(target, 'data-b', 'w');
    setAttr(target, 'data-b', null);
    setAttr(target, 'data-c', undefined);
    setTitle(target, 'T');
    setStyleVar(target, '--v', '1');
    setHidden(target, true);
    setVariant(target, 'is-', 'a');
    setVariant(target, 'is-', 'a');
    setVariant(target, 'is-', 'b');
    check(
      'helpers',
      [
        dump(btn as never),
        dump(plain as never),
        dump(target as never),
        `clicks=${clicks.join()}`,
        `variant=${(target as unknown as Record<string, string>)['__variant_is-']}`,
      ].join('\n'),
    );
  });

  it('KeyedList sync / clear and animateOut', async () => {
    const { h, KeyedList, animateOut, markEntering, prefersReducedMotion } = await import('./dom.component');
    const animations: { frames: unknown; opts: unknown; el: FakeElement; finish: () => void }[] = [];
    (FakeElement.prototype as unknown as { animate: unknown }).animate = function (this: FakeElement, frames: unknown, opts: unknown) {
      const anim: { onfinish?: () => void; oncancel?: () => void } = {};
      animations.push({ frames, opts, el: this, finish: () => anim.onfinish?.() });
      return anim;
    };
    const container = h('ul');
    const list = new KeyedList<{ k: string; t: string }, HTMLElement>(container, {
      key: (item) => item.k,
      create: (item) => h('li', { text: item.t }),
      update: (el, item) => void (el.textContent = item.t),
    });
    const out: string[] = [];
    const snap = (label: string) =>
      out.push(
        `${label}: ${[...container.children].map((c) => `${c instanceof FakeElement ? `${c.dataset.key}=${c.textContent}[${c.className}]` : '?'}`).join(' ')} size=${list.size} keys=${[...list.keys()].join()}`,
      );
    const items = (...keys: string[]) => keys.map((k) => ({ k, t: k.toUpperCase() }));
    list.sync(items('a', 'b', 'c'));
    snap('first');
    list.sync(items('c', 'a', 'b', 'd'));
    snap('reorder');
    list.sync(items('d', 'a', 'a'));
    snap('remove');
    list.sync(items('b', 'd'));
    snap('return-while-leaving');
    for (const a of animations) a.finish();
    snap('finished');
    list.clear();
    snap('clear');
    list.sync(items('x'));
    snap('after-clear');
    out.push(`get=${list.get('x')?.textContent} none=${list.get('q')}`);
    out.push(JSON.stringify(animations.map((a) => ({ frames: a.frames, opts: a.opts }))));
    const lone = h('div');
    markEntering(lone);
    out.push(`entering=${lone.className} reduced=${prefersReducedMotion()}`);
    let done = 0;
    animateOut(lone, () => done++, 100);
    out.push(`animateOut done=${done} anims=${animations.length}`);
    check('keyed-list', out.join('\n'));
    delete (FakeElement.prototype as unknown as { animate?: unknown }).animate;
    const noAnim = h('div');
    animateOut(noAnim, () => done++);
    check('animate-out-fallback', `done=${done}`);
  });

  it('copyText: clipboard, fallback and failure', async () => {
    const { copyText, h } = await import('./dom.component');
    const results: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => void log.push(`write ${t}`) } });
    log = [];
    results.push(`ok=${await copyText('abc')}`);
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => Promise.reject(new Error('no')) } });
    const dialog = h('dialog');
    (dialog as unknown as { open: boolean }).open = true;
    const inner = h('button');
    dialog.append(inner);
    activeElement = inner as unknown as FakeElement;
    results.push(`fallback=${await copyText('def')} dialogKids=${dialog.children.length}`);
    activeElement = null;
    results.push(`bodyFallback=${await copyText('ghi')}`);
    check('copy-text', `${results.join('\n')}\n${log.join('\n')}`);
    vi.stubGlobal('navigator', undefined);
  });
});

describe('character editor pieces', () => {
  it('AppearanceFields: paint, pick and keyboard', async () => {
    const { AppearanceFields } = await import('./appearance-fields.component');
    const { appearanceFromSeed } = await import('../art/art.module');
    log = [];
    const changes: string[] = [];
    const fields = new AppearanceFields((a) => changes.push(JSON.stringify(a)));
    const out: string[] = [dump(fields.preview as never), dump(fields.groups as never)];
    fields.set(appearanceFromSeed(7, { look: 'f' }));
    out.push(dump(fields.preview as never), dump(fields.groups as never));
    const group = (el: FakeElement, key: string) => el.querySelector(`[data-key="${key}"]`)!;
    const groups = fields.groups as unknown as FakeElement;
    group(groups, 'skin')
      .children.filter((c): c is FakeElement => c instanceof FakeElement)[1]
      .click();
    out.push(`after pick: ${changes.length}`, dump(groups));
    const styleRow = group(groups, 'hairStyle');
    styleRow.fire('keydown', { key: 'ArrowRight' });
    styleRow.fire('keydown', { key: 'ArrowLeft' });
    styleRow.fire('keydown', { key: 'x' });
    const accessory = group(groups, 'accessory');
    accessory.children.filter((c): c is FakeElement => c instanceof FakeElement)[0].click();
    out.push(`changes=${changes.length}`, ...changes, dump(groups), log.join('\n'));
    check('appearance-fields', out.join('\n---\n'));
  });

  it('CharacterStyles: refresh, open, save, remove, applyStyle', async () => {
    const { CharacterStyles, applyStyle } = await import('./character/styles.component');
    log = [];
    const events: string[] = [];
    let body: { look: 'f' | 'm'; seed: number; parts: object } | null = { look: 'f', seed: 5, parts: { skin: '#fff' } };
    const styles = new CharacterStyles(
      () => body,
      (s) => events.push(`apply ${s.name}`),
      (t) => events.push(`say ${t}`),
      (o) => events.push(`toggle ${o}`),
    );
    const el = styles.el as unknown as FakeElement;
    const wardrobe = styles.wardrobe as unknown as FakeElement;
    const out: string[] = [dump(el), dump(wardrobe)];
    await styles.refresh();
    out.push(dump(el), dump(wardrobe));
    el.querySelector('button')!.click();
    out.push(dump(el), dump(wardrobe));
    const input = el.querySelector('input')!;
    const saveBtn = el.querySelector('.ui-char__style-btn')!;
    saveBtn.click();
    await Promise.resolve();
    input.fire('keydown', { key: 'Enter' });
    (input as unknown as { value: string }).value = '  Gamma ';
    saveBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    out.push(dump(el), dump(wardrobe));
    wardrobe.querySelector('.ui-char__style')!.click();
    wardrobe.querySelector('.ui-char__style-del')!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    body = null;
    saveBtn.click();
    styles.close();
    out.push(dump(el), dump(wardrobe), events.join('\n'));
    const applied = applyStyle({ id: 'x', name: 'N', look: 'f', seed: 9, parts: { hair: '#abcdef' } }, 'm');
    out.push(JSON.stringify(applied));
    check('character-styles', out.join('\n---\n'));
  });

  it('CharacterEditor: render, start, edit, save, reset', async () => {
    const { CharacterEditor } = await import('./character/editor.component');
    log = [];
    const events: string[] = [];
    const current = agent({ custom: true } as Partial<AgentInfo>);
    const store = {
      snapshot: { meta: { terminal: true } },
      replaying: false,
      mock: false,
      saveCharacter: async (id: string, body: object) => (events.push(`save ${id} ${JSON.stringify(body)}`), undefined),
      resetCharacter: async (id: string) => (events.push(`reset ${id}`), undefined),
    };
    const ctx = { store, agent: () => current, announce: (t: string) => events.push(`announce ${t}`) };
    const editor = new CharacterEditor(ctx as never);
    const dialog = editor.el as unknown as FakeElement;
    const out: string[] = [dump(editor.button as never)];
    editor.open('acc:1');
    editor.render(current, true);
    out.push(dump(editor.button as never));
    editor.button.click();
    const named = dialog.querySelector('input')!;
    out.push(dump(dialog), `open=${(dialog as unknown as { open: boolean }).open}`);
    const buttons = dialog.querySelectorAll('button');
    const byText = (text: string) => buttons.find((b) => b.textContent === text)!;
    byText('Sortear').click();
    (named as unknown as { value: string }).value = '';
    byText('Salvar').click();
    out.push(dump(dialog.querySelector('.ui-char__error')!));
    (named as unknown as { value: string }).value = 'Nova';
    dialog.fire('keydown', { key: 'Enter', target: named });
    await new Promise((resolve) => setTimeout(resolve, 0));
    out.push(`editing-after-save open=${(dialog as unknown as { open: boolean }).open}`);
    editor.button.click();
    byText('Voltar ao sorteio').click();
    out.push(dump(byText('Confirmar: voltar ao sorteio')));
    byText('Confirmar: voltar ao sorteio').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    editor.button.click();
    dialog.fire('keydown', { key: 'Escape' });
    dialog.fire('click', { target: dialog });
    editor.render(agent({ status: 'offline' }), false);
    out.push(events.join('\n'), log.join('\n'));
    check('character-editor', out.join('\n---\n'));
  });
});

describe('avatar, rows and icons', () => {
  it('avatar', async () => {
    const { createAvatar, createAvatarPlaceholder, updateAvatar } = await import('./avatar.component');
    const out: string[] = [];
    for (const size of ['xs', 'sm', 'md', 'lg'] as const) out.push(dump(createAvatar(agent({ seed: 4 }), size) as never));
    const box = createAvatarPlaceholder('md');
    out.push(dump(box as never));
    updateAvatar(box, agent({ seed: 5, kind: 'sub' }), 'lg');
    updateAvatar(box, agent({ seed: 5, kind: 'sub' }), 'xs');
    out.push(dump(box as never));
    check('avatar', out.join('\n---\n'));
  });

  it('rows', async () => {
    const { createAgentRow, updateAgentRow } = await import('./rows.component');
    const picks: string[] = [];
    const row = createAgentRow(agent(), (id) => picks.push(id));
    const out: string[] = [dump(row as never)];
    const account = {
      id: '.claude',
      short: 'C',
      name: 'Conta C',
      color: '#123456',
      configDir: '',
      sessions: 1,
      usageStatus: 'ok',
    } as never;
    updateAgentRow(row, agent({ title: ' Tarefa ' }), account, true, 1000);
    out.push(dump(row as never));
    updateAgentRow(row, agent({ status: 'idle', statusSince: 1000, name: 'Bia' }), undefined, false, 200_000);
    out.push(dump(row as never));
    updateAgentRow(
      row,
      agent({
        kind: 'sub',
        role: 'Explore',
        provider: 'codex',
        activity: { id: 'a', kind: 'other', icon: 'x', text: 'lendo', at: 0 } as never,
      }),
      account,
      false,
      5000,
      [],
    );
    out.push(dump(row as never));
    row.click();
    out.push(`picks=${picks.join()}`);
    check('rows', out.join('\n---\n'));
  });

  it('icons', async () => {
    const icons = await import('./icons/icons.module');
    const out = Object.entries(icons.ICONS).map(([name, svg]) => `${name}=${fnv(String(svg))}:${String(svg).length}`);
    out.push(`custom=${fnv(icons.pixelIcon(['#.', '.##'], { '#': 'red', '.': 'blue' }, 'k'))}`);
    out.push(`default=${icons.pixelIcon(['##', '#.'])}`);
    check('icons', out.join('\n'));
  });
});
