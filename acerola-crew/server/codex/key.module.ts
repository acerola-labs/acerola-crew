// Local key of the Codex hook: a 32-byte secret in ~/.crew/codex-hook.key, the folder of the codex-hook.json that the hook
// already reads (outside CODEX_HOME). Outside Docker the server creates the key if it is missing; in Docker, docker:up
// creates it on the host and mounts it read-only in the container (CREW_CODEX_HOOK_KEY). Each hook call carries a nonce
// (`<epoch ms>.<16 bytes hex>`) and its HMAC proof; the server checks age, reuse and proof (in constant time) and answers
// with its own proof of the same nonce, so the hook knows it talks to this machine's Crew, and not to whoever took the port.
// Nothing here throws.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** File name of the hook key inside its folder. */
export const HOOK_KEY_FILE = 'codex-hook.key';
/** Header that carries the proof HMAC. */
export const PROOF_HEADER = 'x-crew-proof';
/** Header that carries the nonce. */
export const NONCE_HEADER = 'x-crew-nonce';
/** Nonce = `<epoch ms>.<16 bytes hex>`; valid for NONCE_MAX_AGE_MS and only once. */
export const NONCE_MAX_AGE_MS = 60_000;

const KEY_BYTES = 32;
const NONCE_RE = /^(\d{1,16})\.[0-9a-f]{32}$/;
const PROOF_RE = /^[0-9a-f]{64}$/;

/** The key in `file`, only if it has exactly 32 bytes. */
function readKey(file: string): Buffer | undefined {
  try {
    const key = readFileSync(file);
    return key.length === KEY_BYTES ? key : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Sets the key to exactly `mode`, if it belongs to this process's user (outside Windows, where the mode means nothing):
 * fixes an old key that is more open (0644) and adds or removes group read (0640 from docker:up, for the container).
 * A key owned by someone else (the one mounted in the container) stays as it is.
 */
function fixMode(file: string, mode: number): void {
  try {
    const stat = statSync(file);
    if (stat.uid === process.getuid?.() && (stat.mode & 0o777) !== mode) chmodSync(file, mode);
  } catch {
    // No stat or no chmod: the key stays valid as it is.
  }
}

/**
 * Reads `<dir>/codex-hook.key` (32 bytes). create=true creates it (random) if missing. undefined = missing or unreadable.
 * mode: the key's mode (0600; 0640 when the group needs to read, in Docker Engine on Linux), also applied to a key that
 * already exists.
 * dir = `~/.crew` on the host (the same folder as the upstream `codex-hook.json`); in Docker, the mounted file (env
 * `CREW_CODEX_HOOK_KEY` with the path).
 * A file of another size is never overwritten (not even with create): it stays unreadable until someone deletes it.
 */
export function loadHookKey(dir: string, opts: { create?: boolean; mode?: number } = {}): Buffer | undefined {
  const file = join(dir, HOOK_KEY_FILE);
  const mode = opts.mode ?? 0o600;
  const key = readKey(file);
  if (key) fixMode(file, mode);
  if (key || !opts.create) return key;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const fresh = randomBytes(KEY_BYTES);
    // 'wx': only creates; if another process (the server or docker:up) created it in the meantime, its key counts.
    writeFileSync(file, fresh, { mode, flag: 'wx' });
    // The umask may have removed the group read from the 0640.
    fixMode(file, mode);
    return fresh;
  } catch {
    return readKey(file);
  }
}

/** HMAC-SHA256(key, `${role}:${nonce}`) in hex. role 'hook' = the caller proves it is the hook; 'server' = the server proves it is Crew. */
export function keyProof(key: Buffer, role: 'hook' | 'server', nonce: string): string {
  return createHmac('sha256', key).update(`${role}:${nonce}`).digest('hex');
}

/** Drops the nonces whose timestamp is older than the limit. */
function forgetExpired(seen: Map<string, number>, currentMs: number): void {
  for (const [seenNonce, seenAt] of seen) if (currentMs - seenAt > NONCE_MAX_AGE_MS) seen.delete(seenNonce);
}

/** Whether the hook's proof is the HMAC of the nonce, compared in constant time. */
function proofMatches(key: Buffer, nonce: string, proof: string): boolean {
  return timingSafeEqual(Buffer.from(keyProof(key, 'hook', nonce), 'hex'), Buffer.from(proof, 'hex'));
}

/**
 * Checks the nonce (age, reuse: keeps the ones seen in the last NONCE_MAX_AGE_MS) and the hook's proof, in constant time.
 * The age counts backwards and forwards (the Docker VM clock may drift). Only a nonce with a valid proof is kept (whoever
 * lacks the key does not burn nonces nor fill the memory), and each one leaves by its timestamp, when its age passes the
 * limit: before that, a replay would succeed.
 */
export function createProofChecker(
  key: Buffer | undefined,
  now: () => number = Date.now,
): (nonce: string | undefined, proof: string | undefined) => boolean {
  /** Accepted nonces → their timestamp. */
  const seen = new Map<string, number>();
  return (nonce, proof) => {
    if (!key || typeof nonce !== 'string' || typeof proof !== 'string') return false;
    const match = NONCE_RE.exec(nonce);
    if (!match || !PROOF_RE.test(proof)) return false;
    const currentMs = now();
    const createdAt = Number(match[1]);
    if (Math.abs(currentMs - createdAt) > NONCE_MAX_AGE_MS) return false;
    forgetExpired(seen, currentMs);
    if (seen.has(nonce) || !proofMatches(key, nonce, proof)) return false;
    seen.set(nonce, createdAt);
    return true;
  };
}
