// Minimal WebSocket client (RFC 6455), with no dependencies, over a pair of streams: the stdin/stdout of the
// `codex app-server proxy`, which passes bytes to the AF_UNIX socket of the Codex daemon (Node on Windows does not open
// AF_UNIX). Only what the app-server uses: `GET /rpc` handshake (waits for the 101 before any frame), masked text frames
// (client), fragmented messages, ping → pong and close.
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { tr } from '../../../../shared/i18n.module';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
/** WebSocket opcode of a continuation frame. */
export const OP_CONTINUATION = 0x0;
/** WebSocket opcode of a text frame. */
export const OP_TEXT = 0x1;
/** WebSocket opcode of a binary frame. */
export const OP_BINARY = 0x2;
/** WebSocket opcode of a close frame. */
export const OP_CLOSE = 0x8;
/** WebSocket opcode of a ping frame. */
export const OP_PING = 0x9;
/** WebSocket opcode of a pong frame. */
export const OP_PONG = 0xa;
/** Largest frame (and largest reassembled message) accepted: the app-server announces 16 MiB without fragmenting. */
export const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
/** A handshake response larger than this is not an app-server. */
const MAX_HANDSHAKE_BYTES = 16 * 1024;

/** A frame ready to write. Client → server: `mask` (default true); `fin` defaults to true. */
export function encodeFrame(opcode: number, payload: Buffer, opts: { mask?: boolean; fin?: boolean } = {}): Buffer {
  const mask = opts.mask ?? true;
  const fin = opts.fin ?? true;
  const len = payload.length;
  const head = len < 126 ? 2 : len < 65_536 ? 4 : 10;
  const out = Buffer.allocUnsafe(head + (mask ? 4 : 0) + len);
  out[0] = (fin ? 0x80 : 0) | (opcode & 0x0f);
  const maskBit = mask ? 0x80 : 0;
  if (len < 126) out[1] = maskBit | len;
  else if (len < 65_536) {
    out[1] = maskBit | 126;
    out.writeUInt16BE(len, 2);
  } else {
    out[1] = maskBit | 127;
    out.writeBigUInt64BE(BigInt(len), 2);
  }
  if (!mask) {
    payload.copy(out, head);
    return out;
  }
  const key = randomBytes(4);
  key.copy(out, head);
  const start = head + 4;
  for (let i = 0; i < len; i++) out[start + i] = payload[i] ^ key[i & 3];
  return out;
}

/** A decoded WebSocket frame. */
export interface WsFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
}

/** Joins the chunks of the stream and returns the complete frames (unmasked). A frame that is too large throws. */
export class FrameDecoder {
  private buf: Buffer = Buffer.alloc(0);

  constructor(private readonly maxBytes = MAX_MESSAGE_BYTES) {}

  push(chunk: Buffer): WsFrame[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out: WsFrame[] = [];
    for (;;) {
      const bytes = this.buf;
      if (bytes.length < 2) break;
      const masked = (bytes[1] & 0x80) !== 0;
      let len = bytes[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (bytes.length < 4) break;
        len = bytes.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (bytes.length < 10) break;
        const big = bytes.readBigUInt64BE(2);
        if (big > BigInt(this.maxBytes)) throw new Error(tr('frame WebSocket grande demais ({0} bytes)', [big]));
        len = Number(big);
        off = 10;
      }
      if (len > this.maxBytes) throw new Error(tr('frame WebSocket grande demais ({0} bytes)', [len]));
      const keyAt = off;
      if (masked) off += 4;
      if (bytes.length < off + len) break;
      const payload = Buffer.from(bytes.subarray(off, off + len));
      if (masked) for (let i = 0; i < len; i++) payload[i] ^= bytes[keyAt + (i & 3)];
      out.push({ fin: (bytes[0] & 0x80) !== 0, opcode: bytes[0] & 0x0f, payload });
      this.buf = bytes.subarray(off + len);
    }
    return out;
  }
}

/** Upgrade request (without Origin: the app-server refuses requests with an Origin, which come from browsers). */
export function handshakeRequest(key: string, opts: { path?: string; host?: string } = {}): string {
  return [
    `GET ${opts.path ?? '/rpc'} HTTP/1.1`,
    `Host: ${opts.host ?? 'localhost'}`,
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Key: ${key}`,
    'Sec-WebSocket-Version: 13',
    '',
    '',
  ].join('\r\n');
}

/** The expected Sec-WebSocket-Accept for the request's key. */
export function acceptKey(key: string): string {
  return createHash('sha1').update(`${key}${GUID}`).digest('base64');
}

/** Reason for refusing the handshake (the text up to \r\n\r\n), or undefined if it is a valid 101. */
function handshakeError(text: string, key: string): string | undefined {
  const [status = '', ...lines] = text.split('\r\n');
  if (!/^HTTP\/1\.1 101\b/.test(status)) return tr('handshake recusado: {0}', [status.slice(0, 120)]);
  for (const line of lines) {
    const i = line.indexOf(':');
    if (i > 0 && line.slice(0, i).trim().toLowerCase() === 'sec-websocket-accept') {
      return line.slice(i + 1).trim() === acceptKey(key) ? undefined : tr('handshake com Sec-WebSocket-Accept errado');
    }
  }
  return tr('handshake sem Sec-WebSocket-Accept');
}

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
      this.head = Buffer.concat([this.head, data]);
      const end = this.head.indexOf('\r\n\r\n');
      if (end < 0) {
        if (this.head.length > MAX_HANDSHAKE_BYTES) this.fail(new Error(tr('resposta do handshake grande demais')));
        return;
      }
      const err = handshakeError(this.head.subarray(0, end).toString('latin1'), this.key);
      data = this.head.subarray(end + 4);
      this.head = Buffer.alloc(0);
      if (err) return this.fail(new Error(err));
      this.state = 'open';
      const queued = this.queue;
      this.queue = [];
      for (const text of queued) this.sendFrame(OP_TEXT, Buffer.from(text, 'utf8'));
      this.emit('open');
      // The first frame may have come in the same chunk as the 101.
      if (!data.length) return;
    }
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
  };

  private onEnd = (): void => this.finish(tr('o proxy do app-server fechou a saída'));

  private onStreamError = (err: Error): void => this.fail(err);

  private onFrame(frame: WsFrame): void {
    switch (frame.opcode) {
      case OP_PING:
        this.sendFrame(OP_PONG, frame.payload);
        return;
      case OP_PONG:
        return;
      case OP_CLOSE: {
        const code = frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : 1005;
        const why = frame.payload.subarray(2).toString('utf8');
        if (!this.closeSent) this.sendFrame(OP_CLOSE, frame.payload.subarray(0, 2));
        this.finish(why ? tr('o app-server fechou a conexão ({0}: {1})', [code, why]) : tr('o app-server fechou a conexão ({0})', [code]));
        return;
      }
      case OP_TEXT:
      case OP_BINARY:
        if (this.fragmented) return this.fail(new Error(tr('frame de dados no meio de uma mensagem fragmentada')));
        if (frame.fin) {
          if (frame.opcode === OP_TEXT) this.emit('message', frame.payload.toString('utf8'));
          return;
        }
        this.fragmented = true;
        this.partsText = frame.opcode === OP_TEXT;
        this.parts = [frame.payload];
        this.partsBytes = frame.payload.length;
        return;
      case OP_CONTINUATION: {
        if (!this.fragmented) return this.fail(new Error(tr('continuação sem mensagem começada')));
        this.partsBytes += frame.payload.length;
        if (this.partsBytes > MAX_MESSAGE_BYTES) return this.fail(new Error(tr('mensagem WebSocket grande demais')));
        this.parts.push(frame.payload);
        if (!frame.fin) return;
        const msg = Buffer.concat(this.parts);
        this.parts = [];
        this.fragmented = false;
        if (this.partsText) this.emit('message', msg.toString('utf8'));
        return;
      }
      default:
        this.fail(new Error(tr('opcode WebSocket desconhecido ({0})', [frame.opcode])));
    }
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
