// Hook events of Codex (mod/crew-codex/hook.mjs, which `npm run codex:install` adds to <CODEX_HOME>/hooks.json): SessionStart,
// UserPromptSubmit, PreToolUse, PostToolUse, PermissionRequest, Stop, SubagentStart, SubagentStop and SessionEnd arrive here
// with the account and go to the Codex source (CodexLive), which updates the agent right away, without waiting for the
// conversation to reach the file. The events only observe (the response never goes back to the session), but they are only
// valid when they come from the computer itself: local Host (http/app.ts) and the verifyHookCall guard, below. The hook runs
// on the computer and talks to 127.0.0.1: outside Docker, through the loopback; in Docker, through the published port, with
// the gateway's address, and then only with a nonce and proof of the hook's local key (codex/key.ts). The guard
// (http/guard.ts) has already required JSON.
//
//   POST /api/codex/events   (hook)   {account?, codexHome?, event: <hook stdin, texts cut>}: 200 {ok}
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isAbsolute, resolve } from 'node:path';
import type { AccountEntry } from '../accounts/service.module';
import { HttpError, readJson, sendJson } from '../http/app.module';
import { errMsg, log } from '../log.module';
import type { CodexLive } from '../sources/codex/live.type';
import { tr } from '../../shared/i18n.module';
import { keyProof, NONCE_HEADER, PROOF_HEADER } from './key.module';

type Rec = Record<string, unknown>;

/** Connection coming from the computer itself (127.x, ::1 or ::ffff:127.x). */
function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  const address = addr.replace(/^::ffff:/i, '');
  return address === '::1' || /^127\./.test(address);
}

/** Guard of the Codex hook's calls: one per process (http/app.ts creates it), the same for all the routes the hook uses. */
export interface CodexHookAuth {
  /** The hook's local key (codex/key.ts); undefined = missing or unreadable. */
  key: Buffer | undefined;
  /** createProofChecker(key): a single set of nonces already seen, so that a nonce does not count twice, nor in different routes. */
  check: (nonce: string | undefined, proof: string | undefined) => boolean;
  inDocker: boolean;
}

/**
 * Checks a call from the Codex hook (the local Host has already been checked by the route). It only reads headers and the
 * socket: the events route calls it before reading the body; a route that only knows the call is from Codex by the body may
 * call it after readJson.
 * - 'proof': valid nonce and hook proof; the response already carries `x-crew-proof` = keyProof(key, 'server', nonce);
 * - 'loopback': no valid proof, but through the computer's own connection (accepted, without the server's proof);
 * - 'denied': neither (the route answers 403).
 * Outside Docker, a connection from outside the loopback is always refused, with or without proof (the hook runs on the
 * same computer). The server's proof only goes out for a valid hook proof: never for any nonce.
 */
export function verifyHookCall(req: IncomingMessage, res: ServerResponse, auth: CodexHookAuth): 'proof' | 'loopback' | 'denied' {
  const local = isLoopbackAddress(req.socket.remoteAddress);
  if (!local && !auth.inDocker) return 'denied';
  const nonce = req.headers[NONCE_HEADER];
  const proof = req.headers[PROOF_HEADER];
  if (auth.key && typeof nonce === 'string' && typeof proof === 'string' && auth.check(nonce, proof)) {
    res.setHeader(PROOF_HEADER, keyProof(auth.key, 'server', nonce));
    return 'proof';
  }
  return local ? 'loopback' : 'denied';
}

/** One hook event as the route receives it: the account, the CODEX_HOME and the hook's stdin. */
export interface CodexHookEvent {
  /** Account computed by the hook (basename of CODEX_HOME). */
  account?: string;
  /** CODEX_HOME folder of the session, on the computer where the hook runs. */
  codexHome?: string;
  /** The hook's stdin (hook_event_name, session_id...). */
  event: Rec;
}

function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

function shortStr(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : undefined;
}

/** Body of POST /api/codex/events. Without `event` (an object with hook_event_name): 400. */
export function parseCodexEvent(raw: unknown): CodexHookEvent {
  const record = rec(raw);
  const event = rec(record?.event);
  if (!record || !event || typeof event.hook_event_name !== 'string')
    throw new HttpError(400, 'esperado {account?, codexHome?, event: <JSON do hook do Codex>}');
  const out: CodexHookEvent = { event };
  const account = shortStr(record.account, 200);
  const codexHome = shortStr(record.codexHome, 4_096);
  if (account) out.account = account;
  if (codexHome) out.codexHome = codexHome;
  return out;
}

/**
 * Codex account of a hook event: the one of the CODEX_HOME folder it sent (by the host path, AccountInfo.configDir, or the
 * one read by this process); otherwise the one it computed (the basename does not know the disambiguated ids, e.g. ".codex~2").
 */
export function codexAccountOf(
  entries: readonly AccountEntry[],
  account: string | undefined,
  codexHome: string | undefined,
): string | undefined {
  if (codexHome && isAbsolute(codexHome)) {
    const abs = resolve(codexHome);
    const entry = entries.find((x) => resolve(x.detected.configDir) === abs || resolve(x.dir) === abs);
    if (entry) return entry.id;
  }
  return account;
}

/** Handles POST /api/codex/events (method and Host already checked). `ok` = the Codex source used the event. */
export async function handleCodexEvent(
  req: IncomingMessage,
  res: ServerResponse,
  deps: { live?: CodexLive; entries: () => readonly AccountEntry[] },
): Promise<void> {
  const body = parseCodexEvent(await readJson(req));
  let applied = false;
  if (deps.live) {
    try {
      applied = deps.live.applyHookEvent(codexAccountOf(deps.entries(), body.account, body.codexHome), body.event) === true;
    } catch (err) {
      log.warnOnce(`codex-event:${errMsg(err)}`, tr('Eventos do Codex: falha ao aplicar um evento ({0}).', [errMsg(err)]));
    }
  }
  sendJson(res, 200, { ok: applied });
}
