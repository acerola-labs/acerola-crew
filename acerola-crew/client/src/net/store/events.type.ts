// Types of the office store: its events, its connection states and the pieces tests and callers may inject.
import type { FeedItem, Notice, OfficeSnapshot } from '../../../../shared/types.type';

/** How the page is connected to the server: trying, streaming, given up, or running the local simulator. */
export type ConnectionState = 'connecting' | 'open' | 'closed' | 'mock';

/** What the store tells its subscribers, by event name. */
export interface StoreEvents {
  snapshot: OfficeSnapshot;
  feed: FeedItem[];
  /** Items already received that came back with other content (the same id): replaced in place, not new. */
  feedUpdate: FeedItem[];
  notice: Notice;
  connection: ConnectionState;
  /** The server is serving another build of the client: this page is out of date. Emitted once. */
  update: { build: string; current: string };
}

/** The minimum of EventSource the store uses (lets tests inject a fake one). */
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (event: Event) => void): void;
  close(): void;
}

/** Options to build an OfficeStore. */
export interface StoreOptions {
  mock?: boolean;
  /** Mock-mode parameters (default: the page's query string). */
  search?: string;
  /** Stream factory (default: `new EventSource(url)`). */
  eventSource?: (url: string) => EventSourceLike;
}
