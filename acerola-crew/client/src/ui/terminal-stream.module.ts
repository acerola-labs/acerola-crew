// The live connection of the terminal: the SSE stream of a conversation (`init` replaces everything, `append` adds).
import type { TerminalEntry, TerminalInit } from '../../../shared/types.type';
import { ES_CLOSED } from './terminal.config';
import { parseAppend, parseInit } from './terminal-parse.util';

/** State of the connection with the stream. */
export type ConnState = 'connecting' | 'open' | 'reconnecting' | 'failed';

/** What the owner of the stream reacts to. */
export interface StreamHandlers {
  /** The connection state changed (or was just set). */
  onState(): void;
  /** The conversation arrived whole (first connection or reconnection). */
  onInit(init: TerminalInit): void;
  /** New entries of the conversation. */
  onAppend(entries: TerminalEntry[]): void;
}

/** One SSE connection at a time; events of a connection that was replaced are ignored. */
export class TerminalStream {
  /** Where the connection stands now. */
  state: ConnState = 'connecting';
  private source: EventSource | null = null;

  /** Opens the stream of `url` (call `disconnect` first when replacing a connection). */
  connect(url: string, handlers: StreamHandlers): void {
    this.state = 'connecting';
    let source: EventSource;
    try {
      source = new EventSource(url);
    } catch {
      this.state = 'failed';
      handlers.onState();
      return;
    }
    this.source = source;
    this.listen(source, handlers);
    handlers.onState();
  }

  /** Closes the connection, if any. */
  disconnect(): void {
    this.source?.close();
    this.source = null;
  }

  /** The `init` of a conversation arrived: it counts as open even if the `open` event did not come first. */
  markOpen(): void {
    this.state = 'open';
  }

  private listen(source: EventSource, handlers: StreamHandlers): void {
    const current = (action: () => void) => () => {
      if (this.source === source) action();
    };
    source.addEventListener(
      'open',
      current(() => {
        this.state = 'open';
        handlers.onState();
      }),
    );
    source.addEventListener('init', (event) => {
      if (this.source !== source) return;
      const init = parseInit((event as MessageEvent).data);
      if (init) handlers.onInit(init);
    });
    source.addEventListener('append', (event) => {
      if (this.source !== source) return;
      const entries = parseAppend((event as MessageEvent).data);
      if (entries.length) handlers.onAppend(entries);
    });
    source.addEventListener(
      'error',
      current(() => this.onError(source, handlers)),
    );
  }

  private onError(source: EventSource, handlers: StreamHandlers): void {
    // Closed = the server refused (403/404/429) or the browser gave up; otherwise it retries by itself.
    if (source.readyState === ES_CLOSED) {
      source.close();
      this.source = null;
      this.state = 'failed';
    } else {
      this.state = 'reconnecting';
    }
    handlers.onState();
  }
}
