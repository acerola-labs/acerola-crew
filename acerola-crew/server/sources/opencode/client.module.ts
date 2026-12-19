// Client of the OpenCode server (API v2, `opencode serve` 2.x): read-only GETs and the SSE stream of /api/event. The source
// only observes: it never sends a request that occupies the server (prompt, command, permission, interruption).
import { tr } from '../../../shared/i18n.module';

/** Timeout of the GETs (the event stream has none: the source detects a stopped connection by readSse's STALL_MS). */
const REQUEST_TIMEOUT_MS = 10_000;
/** An SSE event larger than this (without the end of a block) is treated as an error: the connection is redone. */
const MAX_EVENT_CHARS = 8 * 1024 * 1024;

/** Session as the server returns it (Session.Info; only the fields the source uses). */
export interface OpenCodeSessionInfo {
  id: string;
  parentID?: string;
  title?: string;
  metadata?: Record<string, unknown>;
  model?: { id?: string };
  location?: { directory?: string };
  time?: { created?: number; updated?: number; archived?: number };
}

/** HTTP response that is not 2xx (the status is enough to decide; nothing from the body goes to the log). */
export class OpenCodeHttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

/** The event stream stayed silent for too long (dead connection). */
export class OpenCodeStallError extends Error {
  constructor() {
    super('stall');
  }
}

/** Options of OpenCodeClient: the server origin, the optional basic auth password and an optional fetch implementation. */
export interface OpenCodeClientOptions {
  /** Origin of the server (e.g. http://127.0.0.1:4096). */
  url: string;
  /** Basic auth password (user `opencode`); missing = no authorization header. */
  password?: string;
  fetch?: typeof fetch;
}

/** Read-only client of the OpenCode server: version, sessions and the event stream. */
export class OpenCodeClient {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: OpenCodeClientOptions) {
    this.fetchImpl = opts.fetch ?? fetch;
  }

  /** Server version (GET /api/info, without an envelope). */
  async info(): Promise<{ version: string }> {
    const body = (await (await this.get('/api/info')).json()) as { version?: unknown };
    return { version: typeof body.version === 'string' ? body.version : '?' };
  }

  /** Ids of the sessions with a turn running now (GET /api/session/active: { data: { [id]: { type: 'running' } } }). */
  async activeIds(): Promise<string[]> {
    const body = (await (await this.get('/api/session/active')).json()) as { data?: Record<string, unknown> };
    return Object.keys(body.data ?? {});
  }

  /** The newest sessions (GET /api/session), from the first page. */
  async recentSessions(limit: number): Promise<OpenCodeSessionInfo[]> {
    const body = (await (await this.get('/api/session', { limit: String(limit), order: 'desc' })).json()) as { data?: unknown };
    return Array.isArray(body.data) ? (body.data as OpenCodeSessionInfo[]) : [];
  }

  /** A session by id; undefined if the server does not know it (404). */
  async session(id: string): Promise<OpenCodeSessionInfo | undefined> {
    try {
      const body = (await (await this.get(`/api/session/${encodeURIComponent(id)}`)).json()) as { data?: OpenCodeSessionInfo };
      return body.data;
    } catch (err) {
      if (err instanceof OpenCodeHttpError && err.status === 404) return undefined;
      throw err;
    }
  }

  /** Opens the SSE stream of /api/event (resolves with the body when the server answers). */
  async openEvents(signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const res = await this.get('/api/event', undefined, { signal, accept: 'text/event-stream', timeout: false });
    if (!res.body) throw new Error(tr('resposta sem corpo'));
    return res.body;
  }

  private async get(
    path: string,
    query?: Record<string, string>,
    options: { signal?: AbortSignal; accept?: string; timeout?: boolean } = {},
  ): Promise<Response> {
    const url = new URL(path, this.opts.url);
    for (const [k, value] of Object.entries(query ?? {})) url.searchParams.set(k, value);
    const headers = requestHeaders(options.accept, this.opts.password);
    const signal = requestSignal(options);
    const res = await this.fetchImpl(url, { headers, ...(signal ? { signal } : {}) });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new OpenCodeHttpError(res.status);
    }
    return res;
  }
}

/**
 * Reads an SSE stream and calls `onEvent` with the JSON of each `data:` (comments, such as the heartbeat, and `event:`/`id:`
 * lines are ignored; invalid JSON too). Resolves when the stream ends; throws if it stays silent for `stallMs`.
 */
export async function readSse(body: ReadableStream<Uint8Array>, onEvent: (data: unknown) => void, stallMs: number): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const chunk = await readWithStall(reader, stallMs);
      if (chunk.done) return;
      buf += decoder.decode(chunk.value, { stream: true }).replace(/\r\n?/g, '\n');
      buf = dispatchBlocks(buf, onEvent);
      if (buf.length > MAX_EVENT_CHARS) throw new Error(tr('evento grande demais'));
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

/** The `data:` lines of one SSE block joined by newlines (empty when the block has none, such as a heartbeat comment). */
function blockData(block: string): string {
  return block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /, ''))
    .join('\n');
}

/** The JSON in the text wrapped in an object (so any value is distinguishable), or undefined when it is not valid JSON. */
function parseJson(text: string): { value: unknown } | undefined {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

/** Calls `onEvent` for each complete block (ended by a blank line) in the buffer; returns what is left of the buffer. */
function dispatchBlocks(buffer: string, onEvent: (data: unknown) => void): string {
  let rest = buffer;
  let end: number;
  while ((end = rest.indexOf('\n\n')) >= 0) {
    const data = blockData(rest.slice(0, end));
    rest = rest.slice(end + 2);
    const parsed = data ? parseJson(data) : undefined;
    if (parsed) onEvent(parsed.value);
  }
  return rest;
}

/** The request headers: the accepted type and, when the server has a password, Basic auth. */
function requestHeaders(accept: string | undefined, password: string | undefined): Record<string, string> {
  const headers: Record<string, string> = { Accept: accept ?? 'application/json' };
  if (password !== undefined) headers.Authorization = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
  return headers;
}

/** The abort signal of a request: the caller's, the default timeout, or both combined (undefined when neither applies). */
function requestSignal(options: { signal?: AbortSignal; timeout?: boolean }): AbortSignal | undefined {
  const timeout = options.timeout === false ? undefined : AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return options.signal && timeout ? AbortSignal.any([options.signal, timeout]) : (options.signal ?? timeout);
}

async function readWithStall(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  stallMs: number,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = reader.read();
  // If the stall wins the race, the pending read is discarded with readSse's finally cancel.
  read.catch(() => undefined);
  const stalled = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new OpenCodeStallError()), stallMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([read, stalled]);
  } finally {
    clearTimeout(timer);
  }
}
