// What this page may do, according to the server (GET /api/access, see AccessInfo). Read before connecting and again on every
// reconnection (app.component.ts). Without an answer (old server, network), only a page opened from the computer itself may act,
// and never "New agent" (opt-in on the server).
import type { AccessInfo } from '../../../shared/types.type';

/** Flags the server must send as booleans for the answer to be trusted (`spawn` is optional and defaults to false). */
const REQUIRED_FLAGS = ['local', 'permissions', 'messages', 'terminal'] as const;

let current: AccessInfo | null = null;
const listeners = new Set<() => void>();

/** Notifies when the access changes (the UI redraws its buttons). Returns the function that unsubscribes. */
export function onAccessChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function sameAccess(left: AccessInfo | null, right: AccessInfo | null): boolean {
  if (!left || !right) return false;
  const keys = Object.keys(left) as (keyof AccessInfo)[];
  return keys.every((key) => left[key] === right[key]) && keys.length === Object.keys(right).length;
}

/** Hostname of the computer itself (localhost, *.localhost, 127.x, ::1). */
export function isLoopbackHostname(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return name === 'localhost' || name.endsWith('.localhost') || name === '::1' || /^127(?:\.\d{1,3}){3}$/.test(name);
}

/** The access to assume when the server did not answer: everything local, nothing remote, never spawning agents. */
export function fallbackAccess(hostname: string): AccessInfo {
  const local = isLoopbackHostname(hostname);
  return { local, permissions: local, messages: local, terminal: local, spawn: false };
}

/** Deadline of GET /api/access (the page does not wait forever before connecting). */
export const ACCESS_TIMEOUT_MS = 5_000;

function isAccessInfo(value: unknown): value is AccessInfo {
  const info = value as Partial<AccessInfo> | null;
  return !!info && REQUIRED_FLAGS.every((flag) => typeof info[flag] === 'boolean');
}

/** Access of this page (the server's, once it has arrived). */
export function access(): AccessInfo {
  return current ?? fallbackAccess(typeof location === 'undefined' ? '' : location.hostname);
}

/** Applies a trusted server answer and notifies the listeners when it differs from what was known. */
function adopt(body: AccessInfo): void {
  const next = { ...body, spawn: (body as { spawn?: unknown }).spawn === true };
  const changed = !sameAccess(current, next);
  current = next;
  if (changed) listeners.forEach((listener) => listener());
}

/** Reads GET /api/access and adopts it; on any failure the previous rule (fallbackAccess) stays. Returns the resulting access. */
export async function loadAccess(fetchImpl: typeof fetch = fetch): Promise<AccessInfo> {
  try {
    const response = await fetchImpl('/api/access', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(ACCESS_TIMEOUT_MS),
    });
    const body: unknown = response.ok ? await response.json() : null;
    if (isAccessInfo(body)) adopt(body);
  } catch {
    // the old rule (fallbackAccess) stays
  }
  return access();
}

/** Test-only: forces the current access. */
export function setAccess(next: AccessInfo | null): void {
  current = next;
}
