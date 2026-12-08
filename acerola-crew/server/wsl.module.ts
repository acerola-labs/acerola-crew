// Crew running in WSL and also watching the Claude Code of Windows on the same machine: its sessions live in
// /mnt/<drive>/Users/<profile>/.claude*, with paths (`C:\...`) and Windows PIDs. This is the translation between the
// two sides: recognizing WSL, converting paths and knowing which Windows PIDs are alive (through tasklist.exe, since a
// Windows PID does not exist in Linux). Plain Node, no dependencies.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Where WSL mounts the Windows drives (automount default; see /etc/wsl.conf). */
export const WSL_MOUNTS = '/mnt';

/** True when Crew runs inside WSL (WSL_DISTRO_NAME is set). */
export function isWsl(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.WSL_DISTRO_NAME?.trim();
}

/** `pidDomain` of the record of a session whose process runs on Windows (e.g. "win32:arthur"). */
export function isWindowsPidDomain(pidDomain: string | undefined): boolean {
  return !!pidDomain?.startsWith('win32');
}

/** `C:\Users\x` -> `/mnt/c/Users/x`. Without a drive letter (UNC, POSIX), returns it as it came. */
export function windowsPathToWsl(path: string, mounts: string = WSL_MOUNTS): string {
  const match = /^([A-Za-z]):(?:[\\/]+(.*))?$/.exec(path);
  if (!match) return path;
  const rest = (match[2] ?? '').replace(/[\\/]+/g, '/').replace(/\/$/, '');
  return rest ? `${mounts}/${match[1].toLowerCase()}/${rest}` : `${mounts}/${match[1].toLowerCase()}`;
}

/** PIDs from `tasklist /FO CSV /NH` (one line per process: "name","pid",...). */
export function parseTasklistPids(csv: string): Set<number> {
  const pids = new Set<number>();
  for (const match of csv.matchAll(/^"[^"]*","(\d+)"/gm)) pids.add(Number(match[1]));
  return pids;
}

const TASKLIST_ARGS = ['/FO', 'CSV', '/NH'];
const TASKLIST_TIMEOUT_MS = 5_000;

/** tasklist.exe by its mounted path (a service may not have the Windows PATH); otherwise, by the PATH. */
function tasklistBin(mounts: string = WSL_MOUNTS): string {
  const abs = join(mounts, 'c', 'Windows', 'System32', 'tasklist.exe');
  return existsSync(abs) ? abs : 'tasklist.exe';
}

function runTasklistSync(): string {
  return execFileSync(tasklistBin(), TASKLIST_ARGS, {
    encoding: 'utf8',
    timeout: TASKLIST_TIMEOUT_MS,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function runTasklist(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(tasklistBin(), TASKLIST_ARGS, { encoding: 'utf8', timeout: TASKLIST_TIMEOUT_MS }, (err, stdout) =>
      err ? reject(err) : resolve(stdout),
    );
  });
}

/** Injection points for WindowsPids: the tasklist readers, the clock and the cache age. */
export interface WindowsPidsOptions {
  /** tasklist output, blocking: only on the first query (the boot needs the answer right away). */
  listSync?: () => string;
  /** tasklist output, in the background: the refreshes. */
  list?: () => Promise<string>;
  now?: () => number;
  /** Age from which the list is refreshed (default 3 s). */
  ttlMs?: number;
}

/**
 * Which Windows PIDs are alive, with a cache: the first query reads the list right away; the following ones answer from the
 * cache and refresh it in the background when it ages (the 1 s polling never waits for tasklist). Without a reliable list
 * (interop off, unexpected output), every PID counts as alive: the session file is what counts, and Claude Code deletes it
 * on exit.
 */
export class WindowsPids {
  private pids: Set<number> | undefined;
  private fetchedAt: number | undefined;
  private refreshing: Promise<void> | undefined;
  private readonly listSync: () => string;
  private readonly list: () => Promise<string>;
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(opts: WindowsPidsOptions = {}) {
    this.listSync = opts.listSync ?? runTasklistSync;
    this.list = opts.list ?? runTasklist;
    this.now = opts.now ?? Date.now;
    this.ttlMs = opts.ttlMs ?? 3_000;
  }

  isAlive(pid: number): boolean {
    if (this.fetchedAt === undefined) {
      try {
        this.store(this.listSync());
      } catch {
        this.store(undefined);
      }
    } else if (this.now() - this.fetchedAt >= this.ttlMs) {
      this.refresh();
    }
    return this.pids ? this.pids.has(pid) : true;
  }

  /** Waits for the refresh in progress (tests). */
  async idle(): Promise<void> {
    await this.refreshing;
  }

  private refresh(): void {
    if (this.refreshing) return;
    this.refreshing = this.list()
      .then(
        (csv) => this.store(csv),
        () => this.store(undefined),
      )
      .finally(() => {
        this.refreshing = undefined;
      });
  }

  private store(csv: string | undefined): void {
    const pids = csv === undefined ? undefined : parseTasklistPids(csv);
    // An empty list is not Windows with no processes: it is an output we do not understand.
    this.pids = pids?.size ? pids : undefined;
    this.fetchedAt = this.now();
  }
}

let shared: WindowsPids | undefined;

/** Is a Windows PID alive? (single process instance: one tasklist serves all accounts). */
export function windowsPidAlive(pid: number): boolean {
  shared ??= new WindowsPids();
  return shared.isAlive(pid);
}
