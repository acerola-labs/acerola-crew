// Edge protections of the HTTP server (they apply to the API, the static files and Vite in dev mode).
//
// 1) DNS rebinding: a malicious site can make its own domain resolve to 127.0.0.1 and thus read /api/snapshot "as if it
//    were the same origin". The browser sends the Host header with the attacker's domain, so we only accept a Host that
//    is a literal IP, `localhost` (or `*.localhost`) or a name allowed in CREW_ALLOWED_HOSTS.
// 2) CSRF: requests that change state (POST) require `Content-Type: application/json` — which a form or a "simple" fetch
//    from another site cannot send without a CORS preflight, which this server never authorizes — and, when there is an
//    `Origin`, it must be from the same origin as the Host or a name in CREW_ALLOWED_HOSTS (another localhost port only
//    passes in dev mode).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { tr } from '../../shared/i18n.module';

/** Names allowed by CREW_ALLOWED_HOSTS (comma-separated list; the port is ignored). */
export function parseAllowedHosts(raw: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const item of (raw ?? '').split(',')) {
    const name = hostnameOf(item.trim());
    if (name) out.add(name);
  }
  return out;
}

/**
 * Host name (lowercase, without the port and without brackets in IPv6) from a Host header or from a `host[:port]`.
 * Returns undefined if the value is invalid.
 */
export function hostnameOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized.startsWith('[')) {
    const end = normalized.indexOf(']');
    if (end < 0) return undefined;
    const rest = normalized.slice(end + 1);
    if (rest && !validPortSuffix(rest)) return undefined;
    return normalized.slice(1, end);
  }
  const match = /^([a-z0-9._-]+)(:\d{1,5})?$/.exec(normalized);
  if (match?.[2] && !validPortSuffix(match[2])) return undefined;
  return match ? match[1].replace(/\.$/, '') : undefined;
}

/** Checks that the `:port` has the correct format, conversion and range. */
function validPortSuffix(suffix: string): boolean {
  if (!/^:\d{1,5}$/.test(suffix)) return false;
  const port = Number(suffix.slice(1));
  return port >= 1 && port <= 65_535;
}

function isLoopbackName(name: string): boolean {
  if (name === 'localhost' || name.endsWith('.localhost')) return true;
  if (name === '::1') return true;
  return isIP(name) === 4 && name.startsWith('127.');
}

/**
 * Local Host header (`localhost`, `*.localhost`, 127.x or `[::1]`; port ignored)? Used by the terminal, the permissions and
 * the messages, which only serve whoever opened the Crew from the computer itself: an IP from the network or a
 * CREW_ALLOWED_HOSTS name (proxy, tunnel) does not count. Missing or invalid: false.
 */
export function isLoopbackHost(host: string | undefined): boolean {
  const name = hostnameOf(host);
  return !!name && isLoopbackName(name);
}

/**
 * Host accepted? A literal IP (there is no DNS involved, so there is no rebinding), `localhost`/`*.localhost` (browsers
 * always resolve to the loopback) or a CREW_ALLOWED_HOSTS name. With no Host header (HTTP/1.0, command-line tools):
 * accepted — browsers always send it.
 */
export function hostAllowed(host: string | undefined, allowed: ReadonlySet<string>): boolean {
  if (host === undefined) return true;
  const name = hostnameOf(host);
  if (!name) return false;
  return isIP(name) !== 0 || isLoopbackName(name) || allowed.has(name);
}

/** Parses an Origin header, accepting only http(s) URLs; undefined for `null`, garbage or other protocols. */
function parseHttpOrigin(origin: string): URL | undefined {
  if (origin === 'null') return undefined;
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Accepted Origin for requests that change state: missing (curl, scripts), from the same origin as the request's Host or
 * a CREW_ALLOWED_HOSTS name. Another localhost/loopback port only passes with `looseLoopback` (dev mode, Vite), as in the
 * terminal (http/pty.ts).
 */
export function originAllowed(
  origin: string | undefined,
  host: string | undefined,
  allowed: ReadonlySet<string>,
  looseLoopback = false,
): boolean {
  if (origin === undefined) return true;
  const url = parseHttpOrigin(origin);
  if (!url) return false;
  if (host !== undefined && url.host.toLowerCase() === host.trim().toLowerCase()) return true;
  const name = hostnameOf(url.host);
  return !!name && ((looseLoopback && isLoopbackName(name)) || allowed.has(name));
}

/** Whether a Content-Type header is JSON (any parameters allowed). */
export function isJsonContentType(value: string | undefined): boolean {
  return !!value && /^application\/json\s*(;|$)/i.test(value.trim());
}

function reject(res: ServerResponse, status: number, message: string): void {
  const body = `${message}\n`;
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

/** Options of createRequestGuard. */
export interface GuardOptions {
  /** Extra names accepted in Host/Origin (CREW_ALLOWED_HOSTS). */
  allowedHosts?: ReadonlySet<string>;
  /** Accepts an Origin from any loopback port (dev mode only, for Vite on another port). */
  looseLoopbackOrigin?: boolean;
}

/**
 * Returns a filter for the start of each request: responds (and returns true) when the request must be refused; otherwise
 * returns false and does not touch the response.
 */
export function createRequestGuard(opts: GuardOptions = {}): (req: IncomingMessage, res: ServerResponse) => boolean {
  const allowed = opts.allowedHosts ?? new Set<string>();
  return (req, res) => refusal(req, allowed, opts.looseLoopbackOrigin ?? false, res);
}

/** Responds with the refusal for a request that must not pass; returns false (untouched response) when it may proceed. */
function refusal(req: IncomingMessage, allowed: ReadonlySet<string>, looseLoopback: boolean, res: ServerResponse): boolean {
  const host = req.headers.host;
  if (!hostAllowed(host, allowed)) {
    reject(
      res,
      403,
      tr('Host não permitido: {0}. Abra o Crew por http://localhost (ou pelo IP) ', [String(host).slice(0, 100)]) +
        tr('ou libere o nome em CREW_ALLOWED_HOSTS.'),
    );
    return true;
  }
  const method = req.method ?? 'GET';
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  return refuseStateChange({ req, host, allowed, looseLoopback }, res);
}

/** Origin and Content-Type checks for requests that change state; responds and returns true when refused. */
function refuseStateChange(
  input: { req: IncomingMessage; host: string | undefined; allowed: ReadonlySet<string>; looseLoopback: boolean },
  res: ServerResponse,
): boolean {
  const { req, host, allowed, looseLoopback } = input;
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  if (!originAllowed(origin, host, allowed, looseLoopback)) {
    reject(res, 403, tr('Origem não permitida.'));
    return true;
  }
  const path = (req.url ?? '/').split('?')[0];
  if (path.startsWith('/api/') && !isJsonContentType(req.headers['content-type'])) {
    reject(res, 415, tr('Envie o corpo como JSON (Content-Type: application/json).'));
    return true;
  }
  return false;
}
