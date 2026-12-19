// Minimal WebSocket client (RFC 6455), with no dependencies, over a pair of streams: the stdin/stdout of the
// `codex app-server proxy`, which passes bytes to the AF_UNIX socket of the Codex daemon (Node on Windows does not open
// AF_UNIX). Only what the app-server uses: `GET /rpc` handshake (waits for the 101 before any frame), masked text frames
// (client), fragmented messages, ping → pong and close.
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { tr } from '../../../../shared/i18n.module';
import {
  FrameDecoder,
  MAX_MESSAGE_BYTES,
  OP_BINARY,
  OP_CLOSE,
  OP_CONTINUATION,
  OP_PING,
  OP_PONG,
  OP_TEXT,
  encodeFrame,
  type WsFrame,
} from './frame.module';
import { MAX_HANDSHAKE_BYTES, handshakeError, handshakeRequest } from './handshake.util';

export {
  FrameDecoder,
  MAX_MESSAGE_BYTES,
  OP_BINARY,
  OP_CLOSE,
  OP_CONTINUATION,
  OP_PING,
  OP_PONG,
  OP_TEXT,
  encodeFrame,
  type WsFrame,
} from './frame.module';
export { acceptKey, handshakeRequest } from './handshake.util';

/**
 * Client WebSocket connection over `input` (bytes from the server) and `output` (bytes to the server).
 * Events: 'open', 'message'(text), 'close'(reason) — only once — and 'error'(err), only if there is a listener
 * (the error also closes the connection). `send` before 'open' is queued.
 */
export class WsConnection extends EventEmitter {
  private state: 'connecting' | 'open' | 'closed' = 'connecting';
  private readonly key = randomBytes(16).toString('base64');
  private readonly decoder = new FrameDecoder();
  private head: Buffer = Buffer.alloc(0);
  private queue: string[] = [];
  private parts: Buffer[] = [];
  private partsBytes = 0;
  private partsText = false;
  private fragmented = false;
  private closeSent = false;

  constructor(
    private readonly input: NodeJS.ReadableStream,
    private readonly output: NodeJS.WritableStream,
    opts: { path?: string } = {},
  ) {
    super();
    input.on('data', this.onData);
    input.on('end', this.onEnd);
    input.on('error', this.onStreamError);
    output.on('error', this.onStreamError);
    // On the next tick: whoever created the connection is still going to add the listeners ('open', 'close'...), and a pair
    // of in-memory streams may answer the 101 on the same stack.
    const request = handshakeRequest(this.key, { path: opts.path });
    process.nextTick(() => {
      if (this.state === 'connecting') this.write(request);
    });
  }

  get isOpen(): boolean {
    return this.state === 'open';
  }

  send(text: string): void {
    if (this.state === 'closed') return;
    if (this.state === 'connecting') {
      this.queue.push(text);
      return;
    }
    this.sendFrame(OP_TEXT, Buffer.from(text, 'utf8'));
  }

  close(): void {
    if (this.state === 'closed') return;
    if (this.state === 'open' && !this.closeSent) {
      const code = Buffer.alloc(2);
      code.writeUInt16BE(1000, 0);
      this.sendFrame(OP_CLOSE, code);
    }
    this.finish(tr('fechada pelo Crew'));
  }

  private onData = (chunk: Buffer | string): void => {
    if (this.state === 'closed') return;
    let data = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    if (this.state === 'connecting') {
      const rest = this.completeHandshake(data);
      // The first frame may have come in the same chunk as the 101.
      if (!rest?.length) return;
      data = rest;
    }
    this.consumeFrames(data);
  };

  /** Accumulates the handshake response; returns the bytes after the 101 once it is complete, or undefined (waiting or failed). */
  private completeHandshake(data: Buffer): Buffer | undefined {
    this.head = Buffer.concat([this.head, data]);
    const end = this.head.indexOf('\r\n\r\n');
    if (end < 0) {
      if (this.head.length > MAX_HANDSHAKE_BYTES) this.fail(new Error(tr('resposta do handshake grande demais')));
      return undefined;
    }
    const err = handshakeError(this.head.subarray(0, end).toString('latin1'), this.key);
    const rest = this.head.subarray(end + 4);
    this.head = Buffer.alloc(0);
    if (err) {
      this.fail(new Error(err));
      return undefined;
    }
    this.state = 'open';
    const queued = this.queue;
    this.queue = [];
    for (const text of queued) this.sendFrame(OP_TEXT, Buffer.from(text, 'utf8'));
    this.emit('open');
    return rest;
  }

  /** Decodes the bytes and handles each complete frame while the connection is open. */
  private consumeFrames(data: Buffer): void {
    let frames: WsFrame[];
    try {
      frames = this.decoder.push(data);
    } catch (err) {
      return this.fail(err as Error);
    }
    for (const frame of frames) {
      if (this.state !== 'open') return;
      this.onFrame(frame);
    }
  }

  private onEnd = (): void => this.finish(tr('o proxy do app-server fechou a saída'));

  private onStreamError = (err: Error): void => this.fail(err);

  /** Handler of each opcode (text and binary share one). */
  private readonly frameHandlers: Record<number, (frame: WsFrame) => void> = {
    [OP_PING]: (frame) => this.sendFrame(OP_PONG, frame.payload),
    [OP_PONG]: () => {},
    [OP_CLOSE]: (frame) => this.onCloseFrame(frame),
    [OP_TEXT]: (frame) => this.onDataFrame(frame),
    [OP_BINARY]: (frame) => this.onDataFrame(frame),
    [OP_CONTINUATION]: (frame) => this.onContinuation(frame),
  };

  private onFrame(frame: WsFrame): void {
    const handler = this.frameHandlers[frame.opcode];
    if (handler) handler(frame);
    else this.fail(new Error(tr('opcode WebSocket desconhecido ({0})', [frame.opcode])));
  }

  private onCloseFrame(frame: WsFrame): void {
    const code = frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : 1005;
    const why = frame.payload.subarray(2).toString('utf8');
    if (!this.closeSent) this.sendFrame(OP_CLOSE, frame.payload.subarray(0, 2));
    this.finish(why ? tr('o app-server fechou a conexão ({0}: {1})', [code, why]) : tr('o app-server fechou a conexão ({0})', [code]));
  }

  /** Text or binary frame: a whole message, or the start of a fragmented one. */
  private onDataFrame(frame: WsFrame): void {
    if (this.fragmented) return this.fail(new Error(tr('frame de dados no meio de uma mensagem fragmentada')));
    if (frame.fin) {
      if (frame.opcode === OP_TEXT) this.emit('message', frame.payload.toString('utf8'));
      return;
    }
    this.fragmented = true;
    this.partsText = frame.opcode === OP_TEXT;
    this.parts = [frame.payload];
    this.partsBytes = frame.payload.length;
  }

  /** Continuation of a fragmented message; the last one emits it (text only). */
  private onContinuation(frame: WsFrame): void {
    if (!this.fragmented) return this.fail(new Error(tr('continuação sem mensagem começada')));
    this.partsBytes += frame.payload.length;
    if (this.partsBytes > MAX_MESSAGE_BYTES) return this.fail(new Error(tr('mensagem WebSocket grande demais')));
    this.parts.push(frame.payload);
    if (!frame.fin) return;
    const msg = Buffer.concat(this.parts);
    this.parts = [];
    this.fragmented = false;
    if (this.partsText) this.emit('message', msg.toString('utf8'));
  }

  private sendFrame(opcode: number, payload: Buffer): void {
    if (opcode === OP_CLOSE) this.closeSent = true;
    this.write(encodeFrame(opcode, payload, { mask: true }));
  }

  private write(data: string | Buffer): void {
    try {
      this.output.write(data);
    } catch (err) {
      this.fail(err as Error);
    }
  }

  private fail(err: Error): void {
    if (this.state === 'closed') return;
    if (this.listenerCount('error') > 0) this.emit('error', err);
    this.finish(err.message);
  }

  private finish(reason: string): void {
    if (this.state === 'closed') return;
    this.state = 'closed';
    this.queue = [];
    this.parts = [];
    this.input.removeListener('data', this.onData);
    this.input.removeListener('end', this.onEnd);
    this.emit('close', reason);
  }
}
