// Synthetic builders for the CodexSource tests: the fake lock probe (the fixture lock is an empty file that nobody holds),
// a long turn (to go past the 1 MB window) and the writing of a half-written line.
import { appendFileSync, existsSync } from 'node:fs';
import { basename } from 'node:path';
import type { LockProber, LockState } from '../../../sources/codex/locks.util';
import { RolloutFixtures } from './fixtures.module';

/**
 * Fake lock probe: a lock that exists is 'held' in 'win32' mode (held by a live process, as on Windows and on Linux with
 * /proc/locks) or 'unknown' in 'exists' mode (macOS/Docker: existence only), unless the test changes the thread state with
 * `set`. A lock that does not exist is 'free', as in the real probes.
 */
export function fakeLockProber(mode: 'win32' | 'exists' = 'win32') {
  const states = new Map<string, LockState>();
  const fallback: LockState = mode === 'exists' ? 'unknown' : 'held';
  const prober: LockProber = {
    mode,
    probe(lockPath: string): LockState {
      if (!existsSync(lockPath)) return 'free';
      return states.get(basename(lockPath, '.lock').toLowerCase()) ?? fallback;
    },
  };
  return {
    prober,
    /** Lock state of the thread (undefined = back to the mode's default). */
    set(thread: string, state: LockState | undefined): void {
      if (state) states.set(thread.toLowerCase(), state);
      else states.delete(thread.toLowerCase());
    },
  };
}

/**
 * Commands of a turn that never ends, with large output, until it passes `bytes`; one every `stepMs` starting at `from`.
 * Each line is about 8 KB (synthetic 'x' output).
 */
// quality-allow: positional signature used by the tests of other agents
export function bigTurn(thread: string, turn: string, bytes: number, from: number, stepMs = 1_000): string[] {
  return buildBigTurn({ thread, turn, bytes, from, stepMs });
}

/** Parameters of a synthetic big turn. */
interface BigTurnSpec {
  thread: string;
  turn: string;
  bytes: number;
  from: number;
  stepMs: number;
}

/** The lines of a synthetic big turn described by `spec`. */
function buildBigTurn({ thread, turn, bytes, from, stepMs }: BigTurnSpec): string[] {
  const output = 'x'.repeat(8 * 1024);
  const out: string[] = [];
  let size = 0;
  for (let i = 0; size < bytes; i++) {
    const line = RolloutFixtures.command(thread, turn, `call_big_${i}`, `echo parte ${i}`, { at: from + i * stepMs, output });
    out.push(line);
    size += Buffer.byteLength(line) + 1;
  }
  return out;
}

/** Appends raw text (without a `\n` at the end): a line that Codex is still writing. */
export function appendRaw(path: string, text: string): void {
  appendFileSync(path, text);
}
