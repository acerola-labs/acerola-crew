// JSON-RPC of the Codex app-server: messages without the "jsonrpc" field, one per WebSocket message. It separates responses
// (to our requests, numeric ids), notifications (no id) and server requests (with id, which can be a number or a string: the
// response must carry the ORIGINAL id).
import { tr } from '../../../../shared/i18n.module';

/** Error answered by the app-server to one of our requests (JSON-RPC error object). */
export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = 'RpcError';
  }
}

interface Waiting {
  ok: (result: unknown) => void;
  fail: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

/** JSON-RPC peer over a send function: matches responses to requests, routes notifications and server requests. */
export class RpcPeer {
  private nextId = 1;
  private readonly waiting = new Map<number, Waiting>();
  private notificationCb?: (method: string, params: unknown) => void;
  private requestCb?: (id: number | string, method: string, params: unknown) => void;
  private closedReason?: string;
  private readonly timeoutMs: number;

  constructor(
    private readonly send: (text: string) => void,
    opts: { timeoutMs?: number } = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  /** Our request; rejects with RpcError (code + message) when the server answers with an error. */
  request(method: string, params?: unknown): Promise<unknown> {
    if (this.closedReason !== undefined) return Promise.reject(new Error(tr('conexão encerrada: {0}', [this.closedReason])));
    const id = this.nextId++;
    return new Promise((resolve, fail) => {
      const pending: Waiting = { ok: resolve, fail };
      if (this.timeoutMs > 0) {
        pending.timer = setTimeout(() => {
          this.waiting.delete(id);
          fail(new Error(tr('sem resposta para {0} em {1} ms', [method, this.timeoutMs])));
        }, this.timeoutMs);
        pending.timer.unref?.();
      }
      this.waiting.set(id, pending);
      try {
        this.send(JSON.stringify(params === undefined ? { id, method } : { id, method, params }));
      } catch (err) {
        this.settle(id);
        fail(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.closedReason !== undefined) return;
    this.send(JSON.stringify(params === undefined ? { method } : { method, params }));
  }

  /** Response to a server request (the first response wins; a late one is ignored by the server). */
  respond(id: number | string, result: unknown): void {
    if (this.closedReason !== undefined) return;
    this.send(JSON.stringify({ id, result }));
  }

  onNotification(callback: (method: string, params: unknown) => void): void {
    this.notificationCb = callback;
  }

  onRequest(callback: (id: number | string, method: string, params: unknown) => void): void {
    this.requestCb = callback;
  }

  /** One received message (the text of a frame). Invalid JSON or an unknown format: ignored. */
  handle(text: string): void {
    if (this.closedReason !== undefined) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    const message = rec(parsed);
    if (!message) return;
    if (typeof message.method === 'string') this.handleIncomingCall(message.method, message);
    else this.handleResponse(message);
  }

  /** A message with a method: a server request (it has an id) or a notification (it has none). */
  private handleIncomingCall(method: string, message: Record<string, unknown>): void {
    const id = message.id;
    if (typeof id === 'number' || typeof id === 'string') this.requestCb?.(id, method, message.params);
    else if (id === undefined) this.notificationCb?.(method, message.params);
  }

  /** A response to one of our requests: resolves or rejects the waiting one. */
  private handleResponse(message: Record<string, unknown>): void {
    const id = message.id;
    if (typeof id !== 'number') return;
    const pending = this.settle(id);
    if (!pending) return;
    const errorBody = rec(message.error);
    if (errorBody) pending.fail(rpcErrorOf(errorBody));
    else pending.ok(message.result);
  }

  /** Connection dropped: rejects the open requests and ignores whatever comes after. */
  close(reason: string): void {
    if (this.closedReason !== undefined) return;
    this.closedReason = reason;
    const all = [...this.waiting.values()];
    this.waiting.clear();
    for (const pending of all) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.fail(new Error(tr('conexão encerrada: {0}', [reason])));
    }
  }

  private settle(id: number): Waiting | undefined {
    const pending = this.waiting.get(id);
    if (!pending) return undefined;
    this.waiting.delete(id);
    if (pending.timer) clearTimeout(pending.timer);
    return pending;
  }
}

/** Builds the RpcError of an error body (code 0 and the default text when the fields are missing). */
function rpcErrorOf(errorBody: Record<string, unknown>): RpcError {
  return new RpcError(
    typeof errorBody.code === 'number' ? errorBody.code : 0,
    typeof errorBody.message === 'string' ? errorBody.message : tr('erro do app-server'),
    errorBody.data,
  );
}
