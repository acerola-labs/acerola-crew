// The live connection to the server (SSE on /api/stream) and its reconnection: when the browser gives up on the stream
// (EventSource closed after an HTTP error, e.g. the server restarting behind a proxy), tries again with a growing wait.
import type { FeedItem, Notice, OfficeSnapshot } from '../../../shared/types.type';
import type { ConnectionState, EventSourceLike } from './store-events.type';
import { reconnectDelay } from './store-reconnect.util';

/** EventSource.CLOSED (a literal constant: EventSource does not exist in the Node used by the tests). */
const EVENT_SOURCE_CLOSED = 2;

/** Where the stream delivers what it receives. */
export interface StreamSinks {
  connection(state: ConnectionState): void;
  snapshot(snapshot: OfficeSnapshot): void;
  feed(items: FeedItem[]): void;
  notice(notice: Notice): void;
}

/** Reads the JSON of an SSE event; corrupted messages are ignored without taking the stream down. */
function parseEvent<Payload>(event: Event, what: string): Payload | null {
  try {
    return JSON.parse((event as MessageEvent).data) as Payload;
  } catch (error) {
    console.warn(`[store] invalid ${what} ignored`, error);
    return null;
  }
}

/** Opens the server stream, reports what arrives and reconnects by itself while it is running. */
export class StreamConnection {
  private source: EventSourceLike | null = null;
  private state: ConnectionState = 'connecting';
  /** Consecutive failed attempts, and the timer of the next one. */
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAt: number | null = null;
  /** Switched off on purpose (stop()): does not reconnect by itself. */
  private stopped = true;
  private readonly onOnline = () => {
    if (!this.stopped && this.state === 'closed') this.restart();
  };

  constructor(
    private readonly openStream: (url: string) => EventSourceLike,
    private readonly sinks: StreamSinks,
  ) {}

  /** When the next automatic reconnection attempt happens (epoch ms), or null. */
  get nextRetryAt(): number | null {
    return this.retryAt;
  }

  /** Opens the stream. */
  start(): void {
    this.stopped = false;
    this.open();
  }

  /** Reconnects right away ("Try now" button), without waiting for the next interval. */
  restart(): void {
    this.clearRetry();
    this.closeSource();
    this.stopped = false;
    this.open();
  }

  /** Closes the stream and stops reconnecting. */
  stop(): void {
    this.stopped = true;
    if (typeof removeEventListener === 'function') removeEventListener('online', this.onOnline);
    this.clearRetry();
    this.closeSource();
  }

  private setState(state: ConnectionState): void {
    this.state = state;
    this.sinks.connection(state);
  }

  private open(): void {
    // Network back (Wi-Fi, VPN): does not wait for the next interval to reconnect.
    if (typeof addEventListener === 'function') addEventListener('online', this.onOnline);
    this.setState('connecting');
    let source: EventSourceLike;
    try {
      source = this.openStream('/api/stream');
    } catch (error) {
      console.error('[store] could not open the stream', error);
      this.setState('closed');
      this.scheduleRetry();
      return;
    }
    this.source = source;
    this.listen(source);
  }

  /** Wires the stream's events; events of a stream that has since been replaced (reconnection) no longer count. */
  private listen(source: EventSourceLike): void {
    const whenCurrent = (handle: (event: Event) => void) => (event: Event) => {
      if (this.source === source) handle(event);
    };
    source.addEventListener(
      'open',
      whenCurrent(() => this.onOpen()),
    );
    source.addEventListener(
      'error',
      whenCurrent(() => this.onError(source)),
    );
    source.addEventListener(
      'snapshot',
      whenCurrent((event) => this.deliver(event, 'snapshot', this.sinks.snapshot)),
    );
    source.addEventListener(
      'feed',
      whenCurrent((event) => this.deliver(event, 'feed', this.sinks.feed)),
    );
    source.addEventListener(
      'notice',
      whenCurrent((event) => this.deliver(event, 'notice', this.sinks.notice)),
    );
  }

  private onOpen(): void {
    this.attempts = 0;
    this.clearRetry();
    this.setState('open');
  }

  private onError(source: EventSourceLike): void {
    // CONNECTING: the browser itself will try again. CLOSED: it gave up; reconnecting is up to us.
    if (source.readyState === EVENT_SOURCE_CLOSED) {
      this.setState('closed');
      this.scheduleRetry();
    } else {
      this.setState('connecting');
    }
  }

  private deliver<Payload>(event: Event, what: string, sink: (payload: Payload) => void): void {
    const payload = parseEvent<Payload>(event, what);
    if (payload) sink(payload);
  }

  private closeSource(): void {
    this.source?.close();
    this.source = null;
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.stopped) return;
    const delay = reconnectDelay(this.attempts);
    this.attempts++;
    this.retryAt = Date.now() + delay;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.retryAt = null;
      if (!this.stopped && this.state === 'closed') {
        this.closeSource();
        this.open();
      }
    }, delay);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryAt = null;
  }
}
