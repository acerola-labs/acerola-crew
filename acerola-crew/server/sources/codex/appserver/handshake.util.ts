// The WebSocket opening handshake of the app-server client: the upgrade request and the check of the 101 response.
import { createHash } from 'node:crypto';
import { tr } from '../../../../shared/i18n.module';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
/** A handshake response larger than this is not an app-server. */
export const MAX_HANDSHAKE_BYTES = 16 * 1024;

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
export function handshakeError(text: string, key: string): string | undefined {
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
