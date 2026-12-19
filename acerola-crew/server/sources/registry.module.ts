// Registry of OPEN Claude Code sessions: <configDir>/sessions/<pid>.json.
// The file exists while the process lives. Outside Docker we also confirm the PID (a file can be left behind if the
// process dies without cleaning up); in Docker the PIDs belong to the host.
// Claude Code session on Windows seen from WSL (`pidDomain` "win32:..."): the PID is checked on Windows (see ../wsl.ts).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentStatus } from '../../shared/types.type';
import { describeWaitingFor } from '../../shared/activity/activity.module';
import { tr } from '../../shared/i18n.module';
import { readProcInfo, sameProcess, type ProcInfo } from '../pty/procinfo.util';
import { isWindowsPidDomain, windowsPidAlive } from '../wsl.module';

/** One open Claude Code session as recorded in its sessions/<pid>.json file. */
export interface RegistryEntry {
  pid: number;
  sessionId: string;
  cwd: string;
  startedAt?: number;
  /** Exact process start (FILETIME on Windows), to notice a reused PID. */
  procStart?: string;
  version?: string;
  kind?: string;
  entrypoint?: string;
  name?: string;
  /** 'busy' | 'idle' | 'waiting' | 'shell' (old versions do not have it; 'shell' = idle with a background shell). */
  status?: string;
  waitingFor?: string;
  /** Custom agent of the session (`claude --agent frinus`). */
  agent?: string;
  updatedAt?: number;
  statusUpdatedAt?: number;
  /** Where the PID is valid: "linux:...", "win32:<user>" (old versions do not have it). */
  pidDomain?: string;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Validates a record's JSON. Missing essential fields -> undefined. */
export function parseRegistryEntry(raw: string): RegistryEntry | undefined {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  if (!j || typeof j !== 'object') return undefined;
  const pid = num(j.pid);
  const sessionId = str(j.sessionId);
  const cwd = str(j.cwd);
  if (pid === undefined || !sessionId || !cwd) return undefined;
  const entry: RegistryEntry = { pid, sessionId, cwd };
  const optional: Array<[keyof RegistryEntry, unknown]> = [
    ['startedAt', num(j.startedAt)],
    ['procStart', str(j.procStart)],
    ['version', str(j.version)],
    ['kind', str(j.kind)],
    ['entrypoint', str(j.entrypoint)],
    ['name', str(j.name)],
    ['status', str(j.status)],
    ['waitingFor', str(j.waitingFor)],
    ['agent', str(j.agent)],
    ['updatedAt', num(j.updatedAt)],
    ['statusUpdatedAt', num(j.statusUpdatedAt)],
    ['pidDomain', str(j.pidDomain)],
  ];
  for (const [field, value] of optional) if (value !== undefined) (entry as unknown as Record<string, unknown>)[field] = value;
  return entry;
}

/**
 * First Claude Code version known to write "shell" in the registry (idle with a background shell).
 * From it on, "idle" is the final word about shells: nothing running in the background.
 */
export const SHELL_STATUS_VERSION = '2.1.292';

/** Compares "x.y.z" versions (suffixes such as "-beta" are ignored). */
export function compareVersions(versionA: string, versionB: string): number {
  const partsA = versionA
    .split(/[.-]/)
    .slice(0, 3)
    .map((x) => Number.parseInt(x, 10) || 0);
  const partsB = versionB
    .split(/[.-]/)
    .slice(0, 3)
    .map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((partsA[i] ?? 0) !== (partsB[i] ?? 0)) return (partsA[i] ?? 0) - (partsB[i] ?? 0);
  return 0;
}

/** Character status of each registry status that is known. */
const REGISTRY_STATUS: Record<string, (entry: RegistryEntry) => { status?: AgentStatus; waitingFor?: string }> = {
  busy: () => ({ status: 'working' }),
  idle: () => ({ status: 'idle' }),
  // Idle, but with background shell(s) running (monitors do not count): waiting for the shell.
  shell: () => ({ status: 'shell' }),
  waiting: (entry) => ({ status: 'waiting', waitingFor: describeWaitingFor(entry.waitingFor) }),
};

/** Registry status -> character status (undefined = unknown; the transcript decides). */
export function registryStatus(entry: RegistryEntry): { status?: AgentStatus; waitingFor?: string } {
  const status = entry.status;
  return status !== undefined && Object.hasOwn(REGISTRY_STATUS, status) ? REGISTRY_STATUS[status](entry) : {};
}

/** Tells whether a process with this PID is running (EPERM counts as alive). */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: the process exists, it is just not ours.
    return (err as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/** Does the session's process run on Windows while we do not (Crew on WSL)? Then its PID is not a PID from here. */
export function isForeignWindowsEntry(entry: RegistryEntry, platform: NodeJS.Platform = process.platform): boolean {
  return platform !== 'win32' && isWindowsPidDomain(entry.pidDomain);
}

/** Options of RegistryReader: how to check PIDs and which platform and process probes to use. */
export interface RegistryReaderOptions {
  checkPid: boolean;
  isAlive?: (pid: number) => boolean;
  /** PID alive on Windows, for the Claude Code sessions on Windows seen from WSL. */
  isWindowsAlive?: (pid: number) => boolean;
  /** Real process start, to notice a reused PID. Without a test isAlive, it queries the system. */
  readProc?: (pid: number) => Promise<ProcInfo | undefined>;
  /** This machine's platform. The WSL tests pass 'linux' even when the runner is Windows. */
  platform?: NodeJS.Platform;
}

/** Result of one poll of the sessions folder: the live entries, and whether the folder could be read. */
export interface RegistryPoll {
  entries: RegistryEntry[];
  ok: boolean;
  error?: string;
}

interface Cached {
  mtimeMs: number;
  size: number;
  entry: RegistryEntry | undefined;
}

/** How long after a record is written it can still change without changing the mtime (FAT: 2 s resolution). */
const SETTLE_MS = 2_000;

/** Reads the sessions folder of a Claude Code config directory, caching each record by file and checking its PID. */
export class RegistryReader {
  private cache = new Map<string, Cached>();
  private readonly sessionsDir: string;
  private readonly isAlive: (pid: number) => boolean;
  private readonly isWindowsAlive: (pid: number) => boolean;
  private readonly readProc?: (pid: number) => Promise<ProcInfo | undefined>;
  /** `<pid>:<start>` -> is the PID still the process that wrote the record? (false is definitive) */
  private readonly same = new Map<string, boolean>();
  private readonly platform: NodeJS.Platform;

  constructor(
    readonly configDir: string,
    private readonly opts: RegistryReaderOptions,
  ) {
    this.sessionsDir = join(configDir, 'sessions');
    this.isAlive = opts.isAlive ?? pidAlive;
    this.isWindowsAlive = opts.isWindowsAlive ?? windowsPidAlive;
    this.platform = opts.platform ?? process.platform;
    // With a test isAlive and no readProc, it does not query the operating system.
    this.readProc = opts.readProc ?? (opts.isAlive ? undefined : readProcInfo);
  }

  /**
   * Is the registry's process alive? A record left over from a crash or reboot may point to a PID reused by another process:
   * check the real start once per session (in the background; until the answer, the PID is trusted) and, after the process
   * died, the record does not come back. Windows session seen from WSL: the PID is checked in the Windows list, without this
   * start comparison.
   */
  private alive(entry: RegistryEntry, key: string): boolean {
    if (isForeignWindowsEntry(entry, this.platform)) return this.isWindowsAlive(entry.pid);
    if (!this.isAlive(entry.pid)) {
      this.same.set(key, false);
      return false;
    }
    const known = this.same.get(key);
    if (known === undefined && this.readProc) {
      this.same.set(key, true);
      void this.readProc(entry.pid).then(
        (info) => info && this.same.set(key, sameProcess(entry, info)),
        () => undefined,
      );
    }
    return known !== false;
  }

  poll(): RegistryPoll {
    const names = this.listSessionFiles();
    if (!Array.isArray(names)) return names;
    const scan = this.scan(names);
    for (const file of [...this.cache.keys()]) if (!scan.seen.has(file)) this.cache.delete(file);
    for (const key of [...this.same.keys()]) if (!scan.keys.has(key)) this.same.delete(key);
    return { entries: scan.entries, ok: true };
  }

  /** Reads every session file: the live entries, the files seen and the process keys seen (to prune the caches). */
  private scan(names: string[]): { entries: RegistryEntry[]; seen: Set<string>; keys: Set<string> } {
    const seen = new Set<string>();
    const keys = new Set<string>();
    const entries: RegistryEntry[] = [];
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const file = join(this.sessionsDir, name);
      seen.add(file);
      const entry = this.entryOf(file);
      if (!entry) continue;
      const key = `${entry.pid}:${entry.procStart ?? entry.startedAt ?? ''}`;
      keys.add(key);
      if (this.opts.checkPid && !this.alive(entry, key)) continue;
      entries.push(entry);
    }
    return { entries, seen, keys };
  }

  /** Names in the sessions folder, or the failed poll when it cannot be read (the cache is dropped then). */
  private listSessionFiles(): string[] | RegistryPoll {
    try {
      return readdirSync(this.sessionsDir);
    } catch (err) {
      this.cache.clear();
      const code = (err as NodeJS.ErrnoException).code;
      return {
        entries: [],
        ok: false,
        error: code === 'ENOENT' ? tr('pasta sessions/ não encontrada') : tr('sessions/ ilegível ({0})', [code ?? tr('erro')]),
      };
    }
  }

  /** The record of a session file (cached by mtime and size); undefined when the file cannot be read or has no good version. */
  private entryOf(file: string): RegistryEntry | undefined {
    let stat;
    try {
      stat = statSync(file);
    } catch {
      return undefined;
    }
    let cached = this.cache.get(file);
    // Written just now: two writes in the same clock tick (on Windows, up to ~16 ms) of the same size ("busy" -> "idle")
    // leave mtime and size equal. Until the file settles, always reread it (it is small).
    const settling = Date.now() - stat.mtimeMs < SETTLE_MS;
    if (!cached || settling || cached.mtimeMs !== stat.mtimeMs || cached.size !== stat.size) {
      const parsed = readRegistryFile(file);
      if (parsed) cached = { mtimeMs: stat.mtimeMs, size: stat.size, entry: parsed };
      // Invalid JSON (file being written): keeps the last good version and tries again in the next cycle.
      else cached = cached ? { ...cached } : { mtimeMs: 0, size: -1, entry: undefined };
      this.cache.set(file, cached);
    }
    return cached.entry;
  }
}

/** Reads and parses a session record; undefined when it cannot be read or is not valid. */
function readRegistryFile(file: string): RegistryEntry | undefined {
  try {
    return parseRegistryEntry(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}
