// Fake OpenCode server for the source tests: the API v2 the source uses (GET /api/info, /api/session,
// /api/session/active, /api/session/:id and the SSE stream /api/event). Events are pushed by the test; each request
// stays in `requests` (the source may only do GET). Synthetic data: invented folders and ids.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A session of the fake server, as the OpenCode API describes it (the fields the source reads). */
export interface FakeSession {
  id: string;
  parentID?: string;
  title?: string;
  directory: string;
  metadata?: Record<string, unknown>;
  created: number;
  updated: number;
  archived?: number;
}

/** A request the fake server received: method, path and the Authorization header, if any. */
export interface FakeRequest {
  method: string;
  path: string;
  auth?: string;
}

/** Fake OpenCode server: serves the API v2 the source uses, with the events pushed by the test. */
export class FakeOpenCode {
  readonly requests: FakeRequest[] = [];
  readonly sessions = new Map<string, FakeSession>();
  /** Sessions with a turn running (GET /api/session/active). */
  readonly active = new Set<string>();
  private readonly streams = new Set<ServerResponse>();
  private server: Server | null = null;
  private eventSeq = 0;
  port = 0;

  constructor(private readonly opts: { password?: string; version?: string } = {}) {}

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Event streams open right now (the test waits for at least 1 before it pushes events). */
  get streamCount(): number {
    return this.streams.size;
  }

  /** Starts the server (on the given port, or on a free one). */
  async start(port = 0): Promise<void> {
    const server = createServer((req, res) => this.handle(req, res));
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => resolve());
    });
    this.server = server;
    this.port = (server.address() as AddressInfo).port;
  }

  /** Shuts down the server and its connections (as if `opencode serve` had exited). */
  async stop(): Promise<void> {
    for (const res of this.streams) res.destroy();
    this.streams.clear();
    const server = this.server;
    this.server = null;
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  /** Closes only the event streams (the server keeps running). */
  endStreams(): void {
    for (const res of this.streams) res.end();
    this.streams.clear();
  }

  /** Pushes an SSE event (envelope like the real server's: id, type, created, location, data). */
  emit(type: string, data: Record<string, unknown>, extra: { directory?: string; created?: number } = {}): void {
    const envelope = {
      id: `evt_test_${++this.eventSeq}`,
      type,
      created: extra.created ?? Date.now(),
      ...(extra.directory ? { location: { directory: extra.directory } } : {}),
      data,
    };
    const frame = `data: ${JSON.stringify(envelope)}\n\n`;
    for (const res of this.streams) res.write(frame);
  }

  /** Only a heartbeat (SSE comment), as the server sends to keep the connection alive. */
  heartbeat(): void {
    for (const res of this.streams) res.write(': heartbeat\n\n');
  }

  /** Requests that are not GET (the source must never make any). */
  nonGetRequests(): FakeRequest[] {
    return this.requests.filter((entry) => entry.method !== 'GET');
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const auth = req.headers.authorization;
    this.requests.push({ method: req.method ?? '', path: url.pathname, ...(auth ? { auth } : {}) });
    if (this.opts.password !== undefined && auth !== this.expectedAuth()) {
      return this.json(res, 401, { _tag: 'UnauthorizedError', message: 'Unauthorized' });
    }
    if (req.method !== 'GET') return this.json(res, 405, { message: 'método não permitido nesta fixture' });
    const route = Object.hasOwn(this.routes, url.pathname) ? this.routes[url.pathname] : this.sessionRoute;
    return route(url, res);
  }

  /** The endpoints with a fixed path. */
  private readonly routes: Record<string, (url: URL, res: ServerResponse) => void> = {
    '/api/info': (_url, res) =>
      this.json(res, 200, { version: this.opts.version ?? '2.1.0', pid: 1, urls: [this.url], paths: { tmp: '/tmp' } }),
    '/api/event': (_url, res) => this.openStream(res),
    '/api/session/active': (_url, res) => {
      const data = Object.fromEntries([...this.active].map((id) => [id, { type: 'running' }]));
      this.json(res, 200, { data });
    },
    '/api/session': (url, res) => {
      const limit = Number(url.searchParams.get('limit') ?? 50);
      const data = [...this.sessions.values()]
        .sort((left, right) => right.updated - left.updated)
        .slice(0, limit)
        .map((session) => this.info(session));
      this.json(res, 200, { data, cursor: { previous: null, next: null } });
    },
  };

  /** GET /api/session/:id, or 404 for anything else. */
  private readonly sessionRoute = (url: URL, res: ServerResponse): void => {
    const match = /^\/api\/session\/([^/]+)$/.exec(url.pathname);
    if (!match) return this.json(res, 404, { message: 'não existe nesta fixture' });
    const session = this.sessions.get(decodeURIComponent(match[1]));
    if (!session) return this.json(res, 404, { _tag: 'SessionNotFoundError', sessionID: match[1], message: 'Session not found' });
    this.json(res, 200, { data: this.info(session) });
  };

  private expectedAuth(): string {
    return `Basic ${Buffer.from(`opencode:${this.opts.password ?? ''}`).toString('base64')}`;
  }

  private openStream(res: ServerResponse): void {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify({ id: 'evt_test_connected', type: 'server.connected', data: {} })}\n\n`);
    this.streams.add(res);
    res.on('close', () => this.streams.delete(res));
  }

  private info(session: FakeSession) {
    return {
      id: session.id,
      ...(session.parentID ? { parentID: session.parentID } : {}),
      projectID: 'projeto-teste',
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: session.created, updated: session.updated, ...(session.archived ? { archived: session.archived } : {}) },
      ...(session.title ? { title: session.title } : {}),
      ...(session.metadata ? { metadata: session.metadata } : {}),
      location: { directory: session.directory },
    };
  }

  private json(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }
}
