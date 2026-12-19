// Real-time streaming (Server-Sent Events) at GET /api/stream.
// Named events: snapshot | feed | notice (the `data` is the protocol JSON in shared/types.ts).
// Snapshots go out throttled (~200 ms); feed and notices go in a batch right after the snapshot.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Notice, OfficeSnapshot } from '../../shared/types.type';
import type { Office } from '../model/office.module';
import { isLoopbackHost } from './guard.util';

/** A slow client (buffered amount above this) is disconnected; the EventSource reconnects. */
const MAX_BUFFERED = 8 * 1024 * 1024;

/** Pushes office snapshots, feed items and notices to connected browsers over Server-Sent Events. */
export class Hub {
  private clients = new Set<ServerResponse>();
  /** Clients that opened the page through a local Host (the only ones that may answer permission requests). */
  private local = new WeakSet<ServerResponse>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pinger: ReturnType<typeof setInterval> | null = null;
  private lastFlush = 0;
  private unsubscribe: (() => void) | null = null;
  private snapshotCbs = new Set<(snap: OfficeSnapshot) => void>();
  private noticeCbs = new Set<(notice: Notice) => void>();
  private readonly throttleMs: number;
  private readonly pingMs: number;
  /** Who may answer through the office; default: local Host. */
  private readonly canAnswer: (req: IncomingMessage) => boolean;

  constructor(
    private readonly office: Office,
    opts: { throttleMs?: number; pingMs?: number; canAnswer?: (req: IncomingMessage) => boolean } = {},
  ) {
    this.throttleMs = opts.throttleMs ?? 200;
    this.pingMs = opts.pingMs ?? 15_000;
    this.canAnswer = opts.canAnswer ?? ((req) => isLoopbackHost(req.headers.host));
  }

  start(): void {
    this.unsubscribe = this.office.onChange(() => this.schedule());
    this.pinger = setInterval(() => this.writeAll(': ping\n\n'), this.pingMs);
    this.pinger.unref?.();
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer) clearTimeout(this.timer);
    if (this.pinger) clearInterval(this.pinger);
    this.timer = null;
    this.pinger = null;
    for (const client of this.clients) client.end();
    this.clients.clear();
  }

  get size(): number {
    return this.clients.size;
  }

  /** Notified on every snapshot sent (e.g. the timeline recorder). */
  onSnapshot(callback: (snap: OfficeSnapshot) => void): () => void {
    this.snapshotCbs.add(callback);
    return () => void this.snapshotCbs.delete(callback);
  }

  /**
   * Notified on every notice sent (e.g. the push notifications). Called after the notice has already gone out to the clients:
   * whoever listens does not change the order or the content of what SSE sends, and an exception here does not break the
   * transmission.
   */
  onNotice(callback: (notice: Notice) => void): () => void {
    this.noticeCbs.add(callback);
    return () => void this.noticeCbs.delete(callback);
  }

  /** Pages connected through a local Host (localhost/127.x): who may answer through the office. */
  get localSize(): number {
    let count = 0;
    for (const client of this.clients) if (this.local.has(client) && !client.destroyed && !client.writableEnded) count++;
    return count;
  }

  /** Connects a client: full snapshot + the last 50 feed items, then the live stream. */
  attach(req: IncomingMessage, res: ServerResponse): void {
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const snapshot = this.current();
    res.write('retry: 2000\n\n');
    res.write(frame('snapshot', snapshot));
    res.write(frame('feed', this.office.recentFeed(50)));
    this.clients.add(res);
    if (this.canAnswer(req)) this.local.add(res);
    const drop = () => this.clients.delete(res);
    req.on('close', drop);
    res.on('close', drop);
    res.on('error', drop);
  }

  /** Closes the revision now and sends what there is. Returns the current snapshot. */
  flush(): OfficeSnapshot {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.lastFlush = Date.now();
    const result = this.office.commit();
    if (result.changed) {
      this.writeAll(frame('snapshot', result.snapshot));
      for (const callback of this.snapshotCbs) {
        try {
          callback(result.snapshot);
        } catch {
          // whoever listens does not disrupt the transmission
        }
      }
    }
    if (result.feed.length) this.writeAll(frame('feed', result.feed));
    for (const notice of result.notices) {
      this.writeAll(frame('notice', notice));
      for (const callback of this.noticeCbs) {
        try {
          callback(notice);
        } catch {
          // whoever listens does not disrupt the transmission
        }
      }
    }
    return result.snapshot;
  }

  /** Current snapshot (after sending what is pending), with `serverTime` of now. */
  current(): OfficeSnapshot {
    return { ...this.flush(), serverTime: Date.now() };
  }

  private schedule(): void {
    if (this.timer) return;
    const wait = Math.max(0, this.lastFlush + this.throttleMs - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, wait);
    this.timer.unref?.();
  }

  private writeAll(chunk: string): void {
    for (const client of this.clients) {
      if (client.destroyed || client.writableEnded) {
        this.clients.delete(client);
        continue;
      }
      if (client.writableLength > MAX_BUFFERED) {
        this.clients.delete(client);
        client.destroy();
        continue;
      }
      client.write(chunk);
    }
  }
}

/** Formats one Server-Sent Events frame with the given event name and JSON data. */
export function frame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
