// Fake Codex app-server for the client tests (and for the parallel-channel service): it answers the WebSocket handshake and
// speaks JSON-RPC like the 0.160.1 daemon, over a pair of in-memory streams (the proxy's side). No test runs codex or opens
// a socket. Synthetic ids and contents.
import { PassThrough } from 'node:stream';
import { acceptKey, encodeFrame, FrameDecoder, OP_CLOSE, OP_PING, OP_TEXT } from '../../../sources/codex/appserver/ws.module';

type Rec = Record<string, unknown>;
/** A FakeHandler that returns this does not answer (the client's request stays pending). */
export const NO_REPLY = Symbol('sem resposta');
/** Answer to a client request: the `result`, NO_REPLY, or throws (`rpcFail`) to answer with a JSON-RPC error. */
export type FakeHandler = (params: Rec, msg: Rec) => unknown;

/** Fake app-server: the bytes the client sends and receives, the requests it made, and handlers that answer them. */
export class FakeAppServer {
  /** Bytes from the server to the client: the `input` of CodexAppServerClient (the proxy's stdout). */
  readonly toClient = new PassThrough();
  /** Bytes from the client to the server: the `output` of CodexAppServerClient (the proxy's stdin). */
  readonly fromClient = new PassThrough();
  /** JSON messages received from the client (requests, notifications and responses), in order. */
  readonly received: Rec[] = [];
  readonly handlers = new Map<string, FakeHandler>();
  /** Everything that arrived before the 101 (the upgrade request and any byte sent too early). */
  head = '';
  /** The client sent the close frame. */
  clientClosed = false;
  private upgraded = false;
  private readonly decoder = new FrameDecoder();

  /** `handshake`: 'accept' (default) answers the 101 right away; 'refuse' answers 403; 'manual' waits for `acceptHandshake()`. */
  constructor(private readonly opts: { handshake?: 'accept' | 'refuse' | 'manual' } = {}) {
    this.handlers.set('initialize', () => ({ userAgent: 'codex-falso/0.160.1' }));
    this.handlers.set('thread/loaded/list', () => ({ data: [], nextCursor: null }));
    this.handlers.set('thread/resume', (params) => ({ thread: { id: params.threadId, source: 'cli' } }));
    this.handlers.set('thread/unsubscribe', () => ({ status: 'unsubscribed' }));
    this.fromClient.on('data', (chunk: Buffer) => this.onData(chunk));
  }

  /** Messages received with this method. */
  calls(method: string): Rec[] {
    return this.received.filter((message) => message.method === method);
  }

  /** Client responses to server requests (without `method`). */
  responses(): Rec[] {
    return this.received.filter((message) => message.method === undefined && ('result' in message || 'error' in message));
  }

  notify(method: string, params: Rec): void {
    this.send({ method, params });
  }

  /** Request from the server to the client (approval etc.), with the id as it came (number or string). */
  request(id: number | string, method: string, params: Rec): void {
    this.send({ id, method, params });
  }

  ping(data = 'p'): void {
    this.toClient.write(encodeFrame(OP_PING, Buffer.from(data), { mask: false }));
  }

  /** Close frame from the server (1000). */
  closeWs(): void {
    this.toClient.write(encodeFrame(OP_CLOSE, Buffer.from([0x03, 0xe8]), { mask: false }));
  }

  /** The proxy left without a close (daemon restarted): end of the stdout. */
  end(): void {
    this.toClient.end();
  }

  /** Answers the 101 ('manual' mode) and processes what has arrived after the upgrade request. */
  acceptHandshake(): void {
    const end = this.head.indexOf('\r\n\r\n');
    if (this.upgraded || end < 0) return;
    this.upgraded = true;
    const key = /Sec-WebSocket-Key: (\S+)/.exec(this.head)?.[1] ?? '';
    this.toClient.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
    );
    const rest = Buffer.from(this.head.slice(end + 4), 'latin1');
    if (rest.length) this.onFrames(rest);
  }

  private send(obj: Rec): void {
    this.toClient.write(encodeFrame(OP_TEXT, Buffer.from(JSON.stringify(obj), 'utf8'), { mask: false }));
  }

  private onData(chunk: Buffer): void {
    if (this.upgraded) return this.onFrames(chunk);
    const wasComplete = this.head.includes('\r\n\r\n');
    this.head += chunk.toString('latin1');
    if (wasComplete || !this.head.includes('\r\n\r\n')) return;
    const mode = this.opts.handshake ?? 'accept';
    if (mode === 'refuse') this.toClient.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    else if (mode === 'accept') this.acceptHandshake();
  }

  private onFrames(chunk: Buffer): void {
    for (const frame of this.decoder.push(chunk)) {
      if (frame.opcode === OP_CLOSE) this.clientClosed = true;
      if (frame.opcode !== OP_TEXT) continue;
      const msg = JSON.parse(frame.payload.toString('utf8')) as Rec;
      this.received.push(msg);
      if (typeof msg.method !== 'string' || msg.id === undefined) continue;
      this.answerRequest(msg.method, msg);
    }
  }

  /** Runs the handler registered for the method and sends its result, or the error it threw. */
  private answerRequest(method: string, msg: Rec): void {
    const handler = this.handlers.get(method);
    if (!handler) {
      this.send({ id: msg.id, error: { code: -32601, message: `método desconhecido: ${method}` } });
      return;
    }
    try {
      const result = handler((msg.params ?? {}) as Rec, msg);
      if (result !== NO_REPLY) this.send({ id: msg.id, result: result ?? {} });
    } catch (err) {
      const failure = err as { code?: number; message?: string };
      this.send({ id: msg.id, error: { code: failure.code ?? -32603, message: failure.message ?? 'erro' } });
    }
  }
}

/** For a FakeHandler to answer a JSON-RPC error. */
export function rpcFail(code: number, message: string): never {
  throw Object.assign(new Error(message), { code });
}

/** Waits for the condition (a 5 ms loop), or fails after `ms`. */
export async function until(cond: () => boolean, timeoutMs = 2_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error('condição não aconteceu a tempo');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
