// Answers of the API: JSON and file responses, the HTTP error with a status, reading the JSON body and the small helpers the
// route handlers share.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tr } from '../../../shared/i18n.module';
import { HOST_WAIT_MS } from '../../host-wait.component';
import { isJsonContentType } from '../guard.util';

const MAX_BODY = 256 * 1024;

/** HTTP error with a status code; the router turns it into a JSON response. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Sends `body` as JSON with the given status and the security headers. */
export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    // The API is only read by the page itself: no "no-cors" reads from other origins.
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.end(data);
}

/**
 * Delivery attachment. Pages and SVG come in a sandbox without scripts (CSP), so they do not run with the office login;
 * PDF and images can open inside the modal (same origin).
 */
export function sendFile(res: ServerResponse, data: Buffer, type: string, name: string): void {
  const active = /^text\/html|^image\/svg/.test(type);
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': data.length,
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
    ...(active
      ? {
          'Content-Security-Policy': "sandbox; default-src 'none'; img-src data: blob: 'self'; style-src 'unsafe-inline'; media-src 'self'",
        }
      : {}),
  });
  res.end(data);
}

/** Reads the JSON body. Requires `Content-Type: application/json` (a barrier against CSRF; see http/guard.ts). */
export function readJson(req: IncomingMessage, max = MAX_BODY): Promise<unknown> {
  if (!isJsonContentType(req.headers['content-type'])) {
    req.resume();
    return Promise.reject(new HttpError(415, tr('envie o corpo como JSON (Content-Type: application/json)')));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      // Too large: keeps draining (without storing) so it can answer 413.
      if (size > max) return void reject(new HttpError(413, tr('corpo grande demais')));
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > max) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, tr('JSON inválido')));
      }
    });
    req.on('error', reject);
  });
}

/** Answers with the error of a failed handler: its own status for an HttpError, 500 for anything else (or just closes). */
export function fail(res: ServerResponse, err: unknown): void {
  if (res.headersSent) return void res.destroy();
  if (err instanceof HttpError) sendJson(res, err.status, { error: err.message });
  else sendJson(res, 500, { error: tr('erro interno') });
}

/** Runs a handler that may reject (or throw) and answers the failure. */
export function runAsync(res: ServerResponse, run: () => Promise<void>): void {
  run().catch((err) => fail(res, err));
}

/** 405 with the Allow header. */
export function methodNotAllowed(res: ServerResponse, allow: string): void {
  res.setHeader('Allow', allow);
  sendJson(res, 405, { error: tr('método não permitido') });
}

/** Decodes a path segment; when it is malformed, answers 400 and returns undefined. */
export function decodeIdOrReply(res: ServerResponse, raw: string): string | undefined {
  try {
    return decodeURIComponent(raw);
  } catch {
    sendJson(res, 400, { error: tr('id inválido') });
    return undefined;
  }
}

/** Status of a refused submission (spawn, dictation): bad request, too many, or a conflict. */
export function submitErrorStatus(error: string): number {
  if (error === 'invalid') return 400;
  return error === 'too-many' ? 429 : 409;
}

/** Connection coming from this computer itself (127.x, ::1 or ::ffff:127.x). */
export function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  const address = addr.replace(/^::ffff:/i, '');
  return address === '::1' || /^127\./.test(address);
}

/**
 * Host helper round: with `?wait=1`, the response waits for work (up to HOST_WAIT_MS). Returns undefined if the
 * connection dropped while waiting (nothing leaves the queue).
 */
export async function hostWait<T>(
  res: ServerResponse,
  url: URL,
  poll: (waitMs: number, signal: AbortSignal) => Promise<T[]>,
): Promise<T[] | undefined> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
  try {
    const list = await poll(url.searchParams.get('wait') === '1' ? HOST_WAIT_MS : 0, controller.signal);
    return controller.signal.aborted ? undefined : list;
  } finally {
    res.off('close', abort);
  }
}
