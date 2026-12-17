// Regression net of the dictation button: the pure helpers and every path of the recording flow (denied microphone,
// unsupported browser, cancel, silence, success with polling, server errors) run against a fake DOM, a fake
// MediaRecorder and a fake server; everything observable is recorded. Re-record with UPDATE_GOLDEN=1 only on purpose.
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { DictationButton, canRecord, dictationAvailable, dictationDone, insertDictation, pickMimeType } from './dictation.component';
import { installFakeDom, makeEvent, serialize, type FakeDomHandle, type FakeElement } from '../fake/part-dom.util';
import { expectGolden } from '../golden-file.util';

let dom: FakeDomHandle;
let log: string[];

/** A MediaRecorder that records its calls and lets the test finish the recording. */
class FakeRecorder {
  static last: FakeRecorder | null = null;
  static supported = ['audio/webm;codecs=opus'];
  static blobSize = 2048;
  state = 'inactive';
  mimeType = 'audio/webm';
  private readonly listeners = new Map<string, Array<(event: unknown) => void>>();
  constructor(
    readonly stream: unknown,
    readonly options?: { mimeType?: string },
  ) {
    FakeRecorder.last = this;
    log.push(`recorder ${JSON.stringify(options ?? null)}`);
  }
  static isTypeSupported(type: string): boolean {
    return FakeRecorder.supported.includes(type);
  }
  addEventListener(type: string, handler: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), handler]);
  }
  start(): void {
    this.state = 'recording';
    log.push('recorder start');
  }
  stop(): void {
    this.state = 'inactive';
    log.push('recorder stop');
    for (const handler of this.listeners.get('dataavailable') ?? []) handler({ data: new Blob([new Uint8Array(FakeRecorder.blobSize)]) });
    for (const handler of this.listeners.get('stop') ?? []) handler({});
  }
}

function installBrowser(options: { secure?: boolean; mic?: 'ok' | 'denied' | 'broken' } = {}): void {
  vi.stubGlobal('window', { isSecureContext: options.secure ?? true });
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: async () => {
        if (options.mic === 'denied') throw Object.assign(new Error('x'), { name: 'NotAllowedError' });
        if (options.mic === 'broken') throw new Error('y');
        return { getTracks: () => [{ stop: () => log.push('track stop') }] };
      },
    },
  });
  vi.stubGlobal(
    'FileReader',
    class {
      onload: (() => void) | null = null;
      result = '';
      readAsDataURL(blob: Blob): void {
        this.result = `data:audio/webm;base64,BYTES${blob.size}`;
        queueMicrotask(() => this.onload?.());
      }
    },
  );
}

function installServer(replies: Array<{ status: number; body: unknown }>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: { method?: string; body?: string }) => {
      log.push(`fetch ${init?.method ?? 'GET'} ${path} ${init?.body ?? ''}`);
      const reply = replies.shift() ?? { status: 200, body: { available: false } };
      return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
    }),
  );
}

const snap = (label: string, button: DictationButton): void => {
  log.push(`${label}: ${serialize(button.el as unknown as FakeElement)} busy=${button.busy}`);
};

async function settle(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await vi.advanceTimersByTimeAsync(700);
}

function makeButton(compact: boolean): DictationButton {
  return new DictationButton(
    (text) => log.push(`onText ${JSON.stringify(text)}`),
    (text, error) => log.push(`say ${error ? 'ERROR ' : ''}${text}`),
    { compact, onStart: () => log.push('onStart') },
  );
}

describe('dictation: golden transcript', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
    dom = installFakeDom();
    log = [];
    FakeRecorder.last = null;
    FakeRecorder.supported = ['audio/webm;codecs=opus'];
    FakeRecorder.blobSize = 2048;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('pure helpers', () => {
    for (const lang of ['pt', 'en', 'es', 'fr', undefined]) log.push(`done ${lang}: ${dictationDone(lang)}`);
    const cases: Array<[string, number, number, string]> = [
      ['', 0, 0, 'hello'],
      ['abc', 3, 3, 'hello'],
      ['abc ', 4, 4, ' hello '],
      ['abc def', 3, 3, 'hello'],
      ['abc def', 4, 7, 'x'],
      ['abc', 1, 1, '   '],
      ['one\ntwo', 3, 3, 'mid'],
    ];
    for (const [value, start, end, text] of cases)
      log.push(`insert ${JSON.stringify([value, start, end, text])} => ${JSON.stringify(insertDictation(value, start, end, text))}`);
    log.push(
      `mime ${pickMimeType(() => false)} ${pickMimeType((type) => type === 'audio/webm')} ${pickMimeType((type) => type.startsWith('audio/mp4'))} ${pickMimeType(
        () => {
          throw new Error('x');
        },
      )}`,
    );
    installBrowser();
    log.push(`canRecord ${canRecord()}`);
    installBrowser({ secure: false });
    log.push(`canRecord insecure ${canRecord()}`);
    expectGolden(import.meta.url, 'dictation-pure', log.join('\n'));
  });

  it('availability is cached for 30 seconds', async () => {
    installBrowser();
    installServer([
      { status: 200, body: { available: true } },
      { status: 500, body: {} },
      { status: 200, body: { available: true } },
    ]);
    log.push(`first ${await dictationAvailable(1_000_000)}`);
    log.push(`cached ${await dictationAvailable(1_010_000)}`);
    log.push(`expired (server error) ${await dictationAvailable(1_040_000)}`);
    log.push(`later ${await dictationAvailable(1_100_000)}`);
    installBrowser({ secure: false });
    log.push(`insecure ${await dictationAvailable(1_200_000)}`);
    expectGolden(import.meta.url, 'dictation-available', log.join('\n'));
  });

  it('recording flow: every path', async () => {
    for (const compact of [false, true]) {
      log.push(`=== compact ${compact}`);
      installBrowser({ secure: false });
      installServer([]);
      const insecure = makeButton(compact);
      snap('initial', insecure);
      insecure.el.dispatchEvent(makeEvent('click'));
      await settle();
      installBrowser({ mic: 'denied' });
      const denied = makeButton(compact);
      denied.el.dispatchEvent(makeEvent('click'));
      await settle();
      installBrowser({ mic: 'broken' });
      makeButton(compact).el.dispatchEvent(makeEvent('click'));
      await settle();

      installBrowser();
      installServer([
        { status: 200, body: { id: 'job 1', status: 'queued' } },
        { status: 200, body: { id: 'job 1', status: 'sent' } },
        { status: 200, body: { id: 'job 1', status: 'done', text: ' hello world ', lang: 'pt' } },
      ]);
      const button = makeButton(compact);
      button.el.dispatchEvent(makeEvent('click'));
      await settle();
      snap('recording', button);
      await vi.advanceTimersByTimeAsync(65_000);
      snap('recording 65s', button);
      button.el.dispatchEvent(makeEvent('click'));
      snap('stopping', button);
      await settle();
      snap('done', button);

      installBrowser();
      installServer([]);
      const cancelled = makeButton(compact);
      cancelled.el.dispatchEvent(makeEvent('click'));
      await settle();
      cancelled.cancel();
      cancelled.cancel();
      await settle();
      snap('cancelled', cancelled);

      FakeRecorder.blobSize = 10;
      const silent = makeButton(compact);
      silent.el.dispatchEvent(makeEvent('click'));
      await settle();
      silent.el.dispatchEvent(makeEvent('click'));
      await settle();
      snap('silent', silent);
      FakeRecorder.blobSize = 2048;

      for (const body of [
        { status: 200, body: { id: 'a', status: 'done', text: '   ', lang: 'en' } },
        { status: 200, body: { id: 'a', status: 'failed', error: 'no model' } },
        { status: 500, body: { error: 'server down' } },
        { status: 502, body: {} },
        { status: 200, body: { id: 'a', status: 'done', text: 'hi', lang: 'es' } },
      ]) {
        installBrowser();
        installServer([body]);
        FakeRecorder.supported = [];
        const flow = makeButton(compact);
        flow.el.dispatchEvent(makeEvent('click'));
        await settle();
        flow.el.dispatchEvent(makeEvent('click'));
        await settle();
        snap(`server ${JSON.stringify(body)}`, flow);
      }
    }
    expectGolden(import.meta.url, 'dictation-flow', log.join('\n'));
  });
});
