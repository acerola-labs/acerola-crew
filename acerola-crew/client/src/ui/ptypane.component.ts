// Screen of the interactive terminal (xterm.js) linked to a server pty (server/pty/manager.ts): output through the SSE
// GET /api/pty/:id/stream (reset | data | exit) and keys/size through POST. Loaded on demand (dynamic import in
// ui/pty.component.ts): xterm only comes in when someone opens an interactive terminal.
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { InputQueues, postPty } from './ptyapi.module';
import { tr } from '../../../shared/i18n.module';

/** Wait after the last resize before telling the server. */
const RESIZE_DEBOUNCE_MS = 120;
/** The same notice is not repeated within this time (keys typed one by one while the server is down). */
const NOTICE_REPEAT_MS = 3000;
/** A screen smaller than this (px) is not fitted: it is not laid out yet. */
const MIN_FIT_PX = 40;
/** Escape sequences that color the lines the pane writes itself: dim for the end of the process, yellow for notices. */
const DIM = '\x1b[2m';
const YELLOW = '\x1b[33m';
const RESET_COLOR = '\x1b[0m';

/** State of the link with the pty, for the window bar. */
export type PaneLink = 'live' | 'reconnecting' | 'lost';

function createTerminal(): Terminal {
  return new Terminal({
    cursorBlink: true,
    fontFamily: "'Cascadia Mono', Consolas, Menlo, monospace",
    fontSize: 13,
    scrollback: 5000,
    theme: { background: '#0a0c12', foreground: '#d5dceb', cursor: '#ffb547', selectionBackground: '#3a4a6b' }, // design-allow: xterm.js theme: it only accepts literal colors, not var()
  });
}

/** The JSON string of an SSE event ('' when it is not one). */
function parseText(event: Event): string {
  try {
    const value = JSON.parse((event as MessageEvent<string>).data) as unknown;
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
}

/** Exit code carried by the `exit` event (0 when absent). */
function exitCodeOf(event: Event): number {
  try {
    return (JSON.parse((event as MessageEvent<string>).data) as { code?: number }).code ?? 0;
  } catch {
    return 0;
  }
}

/** The xterm screen of one pty at a time. */
export class PtyPane {
  readonly el: HTMLElement;
  private term: Terminal;
  private fit: FitAddon;
  private source: EventSource | null = null;
  private id: string | null = null;
  private exited = false;
  /** The server does not know this pty any more: there is no point in sending keys. */
  private lost = false;
  private lastNotice = { text: '', at: 0 };
  /** Input not yet sent, per pty: switching tabs in the middle of a send does not send keys to the wrong pty. */
  private input = new InputQueues((id, err) => {
    if (this.id === id) this.notice(tr('não foi possível enviar: {0}', [err.message]));
  });
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeObserver: ResizeObserver;

  /**
   * `onExit`: the pty ended. `onLink`: the link dropped or came back ('lost' = the server does not know the pty any
   * more, for example after restarting). `onLeave`: F6 (leave the terminal without closing the window).
   */
  constructor(
    private onExit: () => void,
    private onLink: (state: PaneLink) => void = () => undefined,
    private onLeave: () => void = () => undefined,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'ui-pty__screen';
    this.term = createTerminal();
    this.fit = new FitAddon();
    this.term.loadAddon(this.fit);
    this.term.open(this.el);
    this.term.attachCustomKeyEventHandler((event) => this.keepKey(event));
    this.term.onData((data) => this.send(data));
    this.term.onResize(({ cols, rows }) => this.scheduleResize(cols, rows));
    this.resizeObserver = new ResizeObserver(() => this.refit());
    this.resizeObserver.observe(this.el);
  }

  get ptyId(): string | null {
    return this.id;
  }

  /** Links the screen to a server pty (another pty = a new screen). */
  attach(id: string): void {
    if (this.id === id && this.source) return;
    this.detach();
    this.id = id;
    this.exited = false;
    this.lost = false;
    this.term.reset();
    const source = new EventSource(`/api/pty/${encodeURIComponent(id)}/stream`);
    this.source = source;
    source.addEventListener('reset', (event) => this.onReset(event));
    source.addEventListener('data', (event) => this.term.write(parseText(event)));
    source.addEventListener('exit', (event) => this.onProcessExit(source, event));
    source.addEventListener('error', () => this.onStreamError(source));
  }

  detach(): void {
    this.source?.close();
    this.source = null;
    this.id = null;
  }

  focus(): void {
    this.term.focus();
  }

  /** Readjusts columns/rows to the element size (`force` resends to the server even without a change). */
  refit(force = false): void {
    if (!this.el.isConnected || this.el.clientWidth < MIN_FIT_PX || this.el.clientHeight < MIN_FIT_PX) return;
    const before = `${this.term.cols}x${this.term.rows}`;
    try {
      this.fit.fit();
    } catch {
      return;
    }
    if (force && before === `${this.term.cols}x${this.term.rows}`) this.scheduleResize(this.term.cols, this.term.rows);
  }

  /** F6 takes the focus out of the terminal (every other key, Tab and Esc included, belongs to Claude Code). */
  private keepKey(event: KeyboardEvent): boolean {
    if (event.key !== 'F6' || event.ctrlKey || event.metaKey || event.altKey) return true;
    if (event.type === 'keydown') {
      event.preventDefault();
      this.onLeave();
    }
    return false;
  }

  private onReset(event: Event): void {
    this.onLink('live');
    this.term.reset();
    this.term.write(parseText(event));
    this.refit(true);
  }

  private onProcessExit(source: EventSource, event: Event): void {
    this.exited = true;
    const code = exitCodeOf(event);
    this.term.write(
      `\r\n${DIM}[${code ? tr('Claude Code encerrado (código {0})', [code]) : tr('Claude Code encerrado')}]${RESET_COLOR}\r\n`,
    );
    source.close();
    this.onExit();
  }

  /** Dropped: the EventSource retries by itself; closed (the server answered an error, e.g. 404 after restarting) it never comes back. */
  private onStreamError(source: EventSource): void {
    if (this.source !== source || this.exited) return;
    if (source.readyState !== EventSource.CLOSED) {
      this.onLink('reconnecting');
      return;
    }
    this.source = null;
    this.lost = true;
    this.onLink('lost');
  }

  private send(data: string): void {
    if (this.id && !this.exited && !this.lost) this.input.send(this.id, data);
  }

  /** A notice line on the screen (apart from what Claude Code draws). */
  private notice(text: string): void {
    // Key by key with the server down: only one notice.
    const now = Date.now();
    if (text === this.lastNotice.text && now - this.lastNotice.at < NOTICE_REPEAT_MS) return;
    this.lastNotice = { text, at: now };
    this.term.write(`\r\n${YELLOW}[${text}]${RESET_COLOR}\r\n`);
  }

  private scheduleResize(cols: number, rows: number): void {
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      if (this.id && !this.exited) void postPty(`/api/pty/${encodeURIComponent(this.id)}/resize`, { cols, rows }).catch(() => undefined);
    }, RESIZE_DEBOUNCE_MS);
  }
}
