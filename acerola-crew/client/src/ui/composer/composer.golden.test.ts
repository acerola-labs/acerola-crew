// Regression net of the message composer (MessageComposer): drafts per agent, the slash command and `@` file menus,
// attachments, drag and drop, sending with polling and every failure path, dictation callbacks and the status line are
// driven on a fake DOM against a fake store, and everything observable (DOM, store calls) is recorded. Re-record with
// UPDATE_GOLDEN=1 only when a behavior change is intended.
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import type { AgentInfo, OutboxMessage, SessionCommand } from '../../../../shared/types.type';
import { MessageComposer } from './composer.component';
import type { UiContext } from '../context.type';
import { installFakeDom, makeEvent, serialize, type FakeDomHandle, type FakeElement } from '../fake/part-dom.util';
import { expectGolden } from '../golden-file.util';

vi.mock('../../net/access.module', () => ({ access: () => ({ messages: true }) }));
vi.mock('../spawn/spawn.component', () => ({
  fileToBase64: async (file: { name: string }) => `B64(${file.name})`,
  formatBytes: (bytes: number) => `${bytes} B`,
}));

interface FakeDictation {
  el: FakeElement;
  cancelled: number;
  busy: boolean;
  onText(result: { text: string; lang?: string }): void;
  say(text: string, error?: boolean): void;
  options: { onStart?: () => void; compact?: boolean };
}
const dictations: FakeDictation[] = [];

vi.mock('../dictation/dictation.component', async () => {
  const actual = await vi.importActual<typeof import('../dictation/dictation.component')>('../dictation/dictation.component');
  const { FakeElement: Element } = await import('../fake/element.util');
  class FakeDictationButton {
    readonly el = new Element('button');
    busy = false;
    cancelled = 0;
    constructor(
      readonly onText: FakeDictation['onText'],
      readonly say: FakeDictation['say'],
      readonly options: FakeDictation['options'],
    ) {
      dictations.push(this as unknown as FakeDictation);
    }
    cancel(): void {
      this.cancelled++;
    }
  }
  return { ...actual, DictationButton: FakeDictationButton, dictationAvailable: async () => true };
});

let dom: FakeDomHandle;
let log: string[];
let commands: SessionCommand[];
let files: string[];
let sendReplies: Array<{ message: OutboxMessage } | { error: string } | 'throw'>;
let statusReplies: Array<OutboxMessage | null | 'throw'>;
let uploads: Array<{ id: string } | { error: string }>;

const message = (status: OutboxMessage['status'], extra: Partial<OutboxMessage> = {}): OutboxMessage =>
  ({ id: 'm1', status, ...extra }) as OutboxMessage;

function makeAgent(id: string, extra: Partial<AgentInfo> = {}): AgentInfo {
  return { id, name: `Agent ${id}`, kind: 'main', status: 'working', provider: 'claude', canMessage: true, ...extra } as AgentInfo;
}

function fakeContext(): UiContext {
  return {
    invalidate: () => log.push('invalidate'),
    store: {
      mock: false,
      replaying: false,
      snapshot: { meta: { messages: true } },
      projectFiles: async (agentId: string, query: string) => {
        log.push(`projectFiles ${agentId} ${JSON.stringify(query)}`);
        if (query === 'boom') throw new Error('x');
        return files.filter((file) => file.includes(query));
      },
      sessionCommands: async (agentId: string) => {
        log.push(`sessionCommands ${agentId}`);
        return commands;
      },
      uploadMessageAttachment: async (name: string, type: string, data: string) => {
        log.push(`upload ${name} ${type} ${data}`);
        return uploads.shift() ?? { id: `att-${name}` };
      },
      sendMessage: async (agentId: string, text: string, ids: string[]) => {
        log.push(`sendMessage ${agentId} ${JSON.stringify(text)} ${JSON.stringify(ids)}`);
        const reply = sendReplies.shift() ?? { message: message('queued') };
        if (reply === 'throw') throw new Error('offline');
        return reply;
      },
      messageStatus: async (id: string) => {
        log.push(`messageStatus ${id}`);
        const reply = statusReplies.shift() ?? message('queued');
        if (reply === 'throw') throw new Error('offline');
        return reply;
      },
    },
  } as unknown as UiContext;
}

interface Rig {
  composer: MessageComposer;
  root: FakeElement;
  box: FakeElement;
  snap(label: string): void;
  type(value: string, caret?: number): void;
  key(key: string, extra?: Record<string, unknown>): FakeElement;
}

function rig(variant: 'drawer' | 'terminal', onEscape?: () => void): Rig {
  const composer = new MessageComposer(fakeContext(), variant, { onEscape });
  const root = composer.el as unknown as FakeElement;
  dom.document.body.append(root);
  const box = root.querySelector('textarea')!;
  return {
    composer,
    root,
    box,
    snap: (label) => log.push(`${label}: ${serialize(root)}`),
    type: (value, caret = value.length) => {
      box.value = value;
      box.setSelectionRange(caret, caret);
      box.dispatchEvent(makeEvent('input'));
    },
    key: (key, extra = {}) => {
      const event = makeEvent('keydown', {
        key,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        isComposing: false,
        ...extra,
      });
      box.dispatchEvent(event);
      log.push(`key ${key}${JSON.stringify(extra)} prevented=${event.defaultPrevented} stopped=${event.propagationStopped}`);
      return root;
    },
  };
}

async function settle(ms = 100): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

function file(name: string, type: string, size: number): File {
  return Object.defineProperty(new File(['x'], name, { type }), 'size', { value: size });
}

describe('composer: golden transcript', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T12:00:00Z'));
    dom = installFakeDom();
    log = [];
    dictations.length = 0;
    commands = [
      { name: 'help', description: 'Show help', source: 'builtin' },
      { name: 'plugin:review', description: 'Review the code', source: 'plugin' },
      { name: 'compact', description: 'Compact the conversation', source: 'builtin' },
      { name: 'config', description: 'Open the config panel', source: 'builtin' },
    ] as SessionCommand[];
    files = ['src/app.ts', 'src/ui/composer.component.ts', 'README.md', 'docs/my file.md'];
    sendReplies = [];
    statusReplies = [];
    uploads = [];
    let counter = 0;
    vi.stubGlobal('URL', { createObjectURL: () => `blob:${++counter}`, revokeObjectURL: (url: string) => log.push(`revoke ${url}`) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('modes, drafts per agent and the status line text', async () => {
    for (const variant of ['drawer', 'terminal'] as const) {
      log.push(`=== ${variant}`);
      const r = rig(variant);
      r.snap('built');
      const modes: Array<[string, AgentInfo | undefined]> = [
        ['no agent', undefined],
        ['sub agent', makeAgent('s1', { kind: 'sub' })],
        ['offline', makeAgent('o1', { status: 'offline' })],
        ['done', makeAgent('d1', { status: 'done' })],
        ['no plugin', makeAgent('n1', { canMessage: false })],
        ['codex no bridge', makeAgent('c0', { provider: 'codex', canMessage: false })],
        ['ready', makeAgent('a1')],
      ];
      for (const [label, agent] of modes) {
        log.push(`mode ${r.composer.render(agent)} ready=${r.composer.ready}`);
        r.snap(label);
      }
      r.composer.render(makeAgent('a1'));
      r.type('draft for a1');
      r.composer.render(makeAgent('a2'));
      r.snap('switched to a2');
      r.type('draft for a2');
      r.composer.render(makeAgent('a1'));
      r.snap('back to a1');
      r.composer.render(makeAgent('c1', { provider: 'codex' }));
      r.snap('codex agent');
      r.composer.render(makeAgent('a1'), 'history-key');
      r.snap('custom key');
      dom.runFrames();
      await settle();
      r.snap('after frames');
      dictations[dictations.length - 1].options.onStart?.();
      log.push(`cancelled=${dictations.map((d) => d.cancelled).join(',')}`);
    }
    expectGolden(import.meta.url, 'composer-modes', log.join('\n'));
  });

  it('slash command menu and file mention menu', async () => {
    for (const variant of ['drawer', 'terminal'] as const) {
      log.push(`=== ${variant}`);
      const r = rig(variant);
      r.composer.render(makeAgent('a1'));
      r.box.focus();
      r.type('/');
      await settle();
      r.snap('slash opened');
      r.key('ArrowDown');
      r.key('ArrowDown');
      r.key('ArrowUp');
      r.snap('moved');
      r.type('/co');
      r.snap('filtered');
      r.key('Tab');
      r.snap('picked with Tab');
      r.type('/help');
      r.key('Enter');
      r.type('/pl');
      r.key('Enter');
      r.snap('picked with Enter');
      r.type('/review');
      r.key('Escape');
      r.snap('closed with Escape');
      r.key('Escape');
      r.type('/compa');
      r.box.dispatchEvent(makeEvent('keyup'));
      r.box.dispatchEvent(makeEvent('click'));
      r.box.dispatchEvent(makeEvent('blur'));
      r.snap('after blur');
      r.box.focus();
      r.snap('after focus');
      const items = r.root.querySelector('.ui-msg__menu')!.children as FakeElement[];
      if (items[0]) items[0].dispatchEvent(makeEvent('mousedown'));
      r.snap('picked with the mouse');
      r.type('check @sr', 9);
      r.snap('mention pending');
      await settle(90);
      r.snap('mention results');
      r.key('ArrowDown');
      r.key('Enter');
      r.snap('mention picked');
      r.type('see @');
      await settle(90);
      r.type('see @boom');
      await settle(90);
      r.snap('failed search');
      r.type('see @sr');
      await settle(90);
      r.type('see @docs');
      await settle(90);
      r.key('Tab');
      r.snap('mention with spaces');
      r.type('no menu here');
      r.snap('no menu');
      r.type('/x', 2);
      r.composer.render(makeAgent('c1', { provider: 'codex' }));
      await settle();
      r.snap('codex has no slash menu');
      r.composer.render(undefined);
      r.snap('off');
    }
    expectGolden(import.meta.url, 'composer-menus', log.join('\n'));
  });

  it('attachments, drag and drop, paste and escape', async () => {
    let escapes = 0;
    for (const variant of ['drawer', 'terminal'] as const) {
      log.push(`=== ${variant}`);
      const r = rig(variant, variant === 'terminal' ? () => void escapes++ : undefined);
      r.composer.render(makeAgent('a1'));
      const paste = (list: File[]) => {
        const event = makeEvent('paste', { clipboardData: { files: list } });
        r.box.dispatchEvent(event);
        log.push(`paste prevented=${event.defaultPrevented}`);
      };
      paste([]);
      paste([file('shot.png', 'image/png', 2048), file('notes.txt', 'text/plain', 100)]);
      r.snap('two files');
      paste([file('big.bin', 'application/zip', 20 * 1024 * 1024), file('empty.txt', 'text/plain', 0), file('a.md', 'text/markdown', 10)]);
      r.snap('oversized and empty');
      paste([file('c.ts', 'text/plain', 1), file('d.ts', 'text/plain', 1), file('e.ts', 'text/plain', 1), file('f.ts', 'text/plain', 1)]);
      r.snap('over the limit');
      const remove = r.root.querySelector('.ui-spawn__file')!.querySelector('button')!;
      remove.dispatchEvent(makeEvent('click'));
      r.snap('removed one');
      r.composer.render(makeAgent('a2'));
      r.snap('other agent has none');
      r.composer.render(makeAgent('a1'));
      r.snap('back with files');
      const drag = (type: string, fields: Record<string, unknown>) => {
        const event = makeEvent(type, fields);
        r.root.dispatchEvent(event);
        log.push(`${type} prevented=${event.defaultPrevented}`);
      };
      drag('dragover', { dataTransfer: { types: ['text/plain'] } });
      drag('dragover', { dataTransfer: { types: ['Files'] } });
      r.snap('dragging over');
      drag('dragleave', { relatedTarget: r.box });
      r.snap('left into a child');
      drag('dragleave', { relatedTarget: null });
      r.snap('left');
      drag('drop', { dataTransfer: { types: ['text/plain'], files: [] } });
      drag('drop', { dataTransfer: { types: ['Files'], files: [file('dropped.pdf', 'application/pdf', 5)] } });
      r.snap('dropped');
      r.composer.render(makeAgent('n1', { canMessage: false }));
      paste([file('late.png', 'image/png', 3)]);
      drag('dragover', { dataTransfer: { types: ['Files'] } });
      r.composer.render(makeAgent('a1'));
      r.key('Escape');
      log.push(`escapes=${escapes} active=${String(dom.document.activeElement === r.box)}`);
      r.root.dispatchEvent(makeEvent('mousedown', { target: r.root.querySelector('.ui-msg__row') }));
    }
    expectGolden(import.meta.url, 'composer-attachments', log.join('\n'));
  });

  it('sending: success, polling, failures and sendText', async () => {
    for (const variant of ['drawer', 'terminal'] as const) {
      log.push(`=== ${variant}`);
      const r = rig(variant);
      r.composer.render(makeAgent('a1'));
      r.key('Enter');
      r.type('hello   \n\n');
      r.key('Enter', { shiftKey: true });
      r.key('Enter', { isComposing: true });
      sendReplies.push({ message: message('queued') });
      statusReplies.push(message('sent'), message('delivered'));
      r.key('Enter');
      r.snap('sending');
      await settle(700);
      r.composer.render(makeAgent('a1'));
      r.snap('queued');
      await settle(2_000);
      r.composer.render(makeAgent('a1'));
      r.snap('sent');
      await settle(2_000);
      r.composer.render(makeAgent('a1'));
      r.snap('delivered');
      await settle(13_000);
      r.composer.render(makeAgent('a1'));
      r.snap('delivered faded');

      r.type('with files');
      r.composer.render(makeAgent('a1'));
      const paste = (list: File[]) => r.box.dispatchEvent(makeEvent('paste', { clipboardData: { files: list } }));
      paste([file('one.png', 'image/png', 10), file('two.txt', 'text/plain', 20)]);
      uploads.push({ id: 'u1' }, { error: 'too big' });
      r.key('Enter');
      await settle(300);
      r.snap('upload failed');
      uploads.push({ id: 'u1' }, { id: 'u2' });
      sendReplies.push({ message: message('delivered', { id: 'm2' }) });
      r.key('Enter');
      await settle(300);
      r.snap('sent with attachments');

      r.type('rejected text');
      sendReplies.push({ error: 'server says no' });
      r.key('Enter');
      await settle(300);
      r.snap('rejected');
      sendReplies.push('throw');
      r.key('Enter');
      await settle(300);
      r.snap('offline');
      sendReplies.push({ message: message('failed', { id: 'm3', error: 'nobody home' }) });
      r.key('Enter');
      await settle(300);
      r.snap('failed on arrival');

      r.type('lost text');
      sendReplies.push({ message: message('queued', { id: 'm4' }) });
      statusReplies.push('throw', null);
      r.key('Enter');
      await settle(5_000);
      r.snap('lost');
      r.type('slow text');
      sendReplies.push({ message: message('queued', { id: 'm5' }) });
      for (let n = 0; n < 60; n++) statusReplies.push(message('queued', { id: 'm5' }));
      r.key('Enter');
      await settle(130_000);
      r.snap('timed out');
      r.type('typing during send');
      sendReplies.push({ message: message('queued', { id: 'm6' }) });
      r.key('Enter');
      r.type('typing during send, more');
      await settle(300);
      r.snap('kept the newer text');
      r.type('replaced by another send');
      sendReplies.push({ message: message('sent', { id: 'm7' }) });
      r.key('Enter');
      sendReplies.push({ message: message('sent', { id: 'm8' }) });
      await settle(50);
      log.push(`sendText ${r.composer.sendText('via reply')}`);
      await settle(5_000);
      r.snap('after sendText');
      log.push(`sendText empty ${r.composer.sendText('   ')}`);
      r.composer.render(undefined);
      log.push(`sendText off ${r.composer.sendText('hi')}`);

      r.composer.render(makeAgent('c1', { provider: 'codex' }));
      r.type('to codex');
      sendReplies.push({ message: message('delivered', { id: 'm9' }) });
      r.key('Enter');
      await settle(300);
      r.snap('codex delivered');
      r.type('to codex again');
      sendReplies.push({ message: message('queued', { id: 'm10' }) });
      for (let n = 0; n < 60; n++) statusReplies.push(message('queued', { id: 'm10' }));
      r.key('Enter');
      await settle(130_000);
      r.snap('codex timed out');
    }
    expectGolden(import.meta.url, 'composer-send', log.join('\n'));
  });

  it('dictation callbacks', async () => {
    const r = rig('drawer');
    r.composer.render(makeAgent('a1'));
    await settle();
    const dictation = dictations[0];
    r.snap('with the mic');
    r.type('hello world', 5);
    dictation.options.onStart?.();
    dictation.onText({ text: 'dictated' });
    r.snap('inserted at the caret');
    r.composer.render(makeAgent('a2'));
    dictation.onText({ text: 'for the first agent' });
    r.composer.render(makeAgent('a1'));
    r.snap('went to the draft of a1');
    dictation.say('Gravando…');
    r.snap('recording');
    dictation.say('Done', false);
    r.snap('done');
    await settle(7_000);
    r.snap('done faded');
    dictation.say('Broke', true);
    await settle(7_000);
    r.snap('error stays');
    dictation.say('');
    r.snap('cleared');
    r.composer.render(makeAgent('n1', { canMessage: false }));
    r.snap('not ready');
    dictation.options.onStart?.();
    dictation.onText({ text: 'while off' });
    r.type('x'.repeat(10));
    expectGolden(import.meta.url, 'composer-dictation', log.join('\n'));
  });
});
