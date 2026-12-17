// WebSocket frames (RFC 6455) for the app-server client: the opcodes, the encoder (client → server, masked) and the decoder
// that joins the chunks of the stream into complete frames.
import { randomBytes } from 'node:crypto';
import { tr } from '../../../../shared/i18n.module';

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

/** Bytes of the frame head (flags, length and extended length) for a payload of `len` bytes. */
function headSize(len: number): number {
  if (len < 126) return 2;
  return len < 65_536 ? 4 : 10;
}

/** Writes the second byte (mask bit + length) and the extended length, if any. */
function writeLength(out: Buffer, len: number, maskBit: number): void {
  if (len < 126) {
    out[1] = maskBit | len;
  } else if (len < 65_536) {
    out[1] = maskBit | 126;
    out.writeUInt16BE(len, 2);
  } else {
    out[1] = maskBit | 127;
    out.writeBigUInt64BE(BigInt(len), 2);
  }
}

/** A frame ready to write. Client → server: `mask` (default true); `fin` defaults to true. */
export function encodeFrame(opcode: number, payload: Buffer, opts: { mask?: boolean; fin?: boolean } = {}): Buffer {
  const mask = opts.mask ?? true;
  const fin = opts.fin ?? true;
  const len = payload.length;
  const head = headSize(len);
  const out = Buffer.allocUnsafe(head + (mask ? 4 : 0) + len);
  out[0] = (fin ? 0x80 : 0) | (opcode & 0x0f);
  writeLength(out, len, mask ? 0x80 : 0);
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

/** Where the payload of a frame sits: its size, the offset of the mask key (or payload) and whether it is masked. */
interface FrameHead {
  masked: boolean;
  len: number;
  off: number;
}

/** Reads the head of the frame at the start of `bytes`; undefined when it is still incomplete. Too large throws. */
function readFrameHead(bytes: Buffer, maxBytes: number): FrameHead | undefined {
  if (bytes.length < 2) return undefined;
  const masked = (bytes[1] & 0x80) !== 0;
  let len = bytes[1] & 0x7f;
  let off = 2;
  if (len === 126) {
    if (bytes.length < 4) return undefined;
    len = bytes.readUInt16BE(2);
    off = 4;
  } else if (len === 127) {
    if (bytes.length < 10) return undefined;
    const big = bytes.readBigUInt64BE(2);
    if (big > BigInt(maxBytes)) throw new Error(tr('frame WebSocket grande demais ({0} bytes)', [big]));
    len = Number(big);
    off = 10;
  }
  if (len > maxBytes) throw new Error(tr('frame WebSocket grande demais ({0} bytes)', [len]));
  return { masked, len, off };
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
      const head = readFrameHead(bytes, this.maxBytes);
      if (!head) break;
      const { masked, len } = head;
      const keyAt = head.off;
      const off = masked ? head.off + 4 : head.off;
      if (bytes.length < off + len) break;
      const payload = Buffer.from(bytes.subarray(off, off + len));
      if (masked) for (let i = 0; i < len; i++) payload[i] ^= bytes[keyAt + (i & 3)];
      out.push({ fin: (bytes[0] & 0x80) !== 0, opcode: bytes[0] & 0x0f, payload });
      this.buf = bytes.subarray(off + len);
    }
    return out;
  }
}
