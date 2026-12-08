// Check that a PID is still that Claude Code before ending or taking it over. The session registry
// (<account>/sessions/<pid>.json) can be left behind after a crash or a computer restart, and the PID may have been
// reused by another process of the user: then "End" would send the signal to it.
// Compares the process's real start (operating system) with the one in the registry, and the executable name.
import { execFile } from 'node:child_process';
import { basename } from 'node:path';

/** What the operating system reports about a live process. */
export interface ProcInfo {
  /** Process start, in ms since 1970 (NaN when the system denies it, as with system processes). */
  startMs: number;
  /** Executable name (without folder or extension). */
  name: string;
  /** Exact start as Windows reports it (FILETIME), the same format as the `procStart` of the registry on Windows. */
  fileTime?: string;
}

/** What the Claude Code session registry stores about the process. */
export interface RegisteredProc {
  startedAt?: number;
  procStart?: string;
}

/** Difference between 1601 (FILETIME) and 1970, in ms. */
const FILETIME_EPOCH_MS = 11_644_473_600_000;
/** The registry is written right after the process starts: the real start is up to 2 min earlier (or 5 s later, clock skew). */
const START_BEFORE_MS = 120_000;
const START_AFTER_MS = 5_000;

/** Claude Code executable: `claude`, the Node/Bun that runs the npm package, or the native binary named after its version. */
export function looksLikeClaude(name: string): boolean {
  const baseName = basename(name.trim()).replace(/\.exe$/i, '');
  return /^(claude|node|bun)$/i.test(baseName) || /^\d+\.\d+\.\d+/.test(baseName);
}

/** Is the live process `info` the same one that wrote `reg`? */
export function sameProcess(reg: RegisteredProc, info: ProcInfo): boolean {
  if (!looksLikeClaude(info.name)) return false;
  // Windows: the registry stores the exact FILETIME of the start; when both exist, they must be equal.
  if (reg.procStart && info.fileTime && /^\d+$/.test(reg.procStart)) return reg.procStart === info.fileTime;
  if (typeof reg.startedAt !== 'number' || !Number.isFinite(reg.startedAt)) return false;
  return info.startMs >= reg.startedAt - START_BEFORE_MS && info.startMs <= reg.startedAt + START_AFTER_MS;
}

function run(file: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 10_000, env }, (err, stdout) => resolve(err ? undefined : String(stdout)));
  });
}

/** Start and name of a live process (undefined if it does not exist or it could not be known). */
export async function readProcInfo(pid: number, platform: NodeJS.Platform = process.platform): Promise<ProcInfo | undefined> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;
  if (platform === 'win32') {
    const out = await run('powershell.exe', [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      // System processes (svchost etc.) deny StartTime: '-' takes its place; the name still says it is not Claude.
      `$p = Get-Process -Id ${pid} -ErrorAction Stop; try { $p.StartTime.ToFileTimeUtc() } catch { '-' }; $p.ProcessName`,
    ]);
    return out === undefined ? undefined : parseWindows(out);
  }
  // macOS and Linux: lstart in English (LC_ALL=C) and the executable name.
  const out = await run('ps', ['-o', 'lstart=', '-o', 'comm=', '-p', String(pid)], { ...process.env, LC_ALL: 'C', LANG: 'C' });
  return out === undefined ? undefined : parsePs(out);
}

/** PowerShell output: FILETIME (or '-', denied) on the first line, name on the second. */
export function parseWindows(out: string): ProcInfo | undefined {
  const [fileTimeText, name] = out
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim());
  if (fileTimeText === '-' && name) return { startMs: Number.NaN, name };
  if (!fileTimeText || !/^\d+$/.test(fileTimeText) || !name) return undefined;
  return { startMs: Number(BigInt(fileTimeText) / 10_000n) - FILETIME_EPOCH_MS, name, fileTime: fileTimeText };
}

/** ps output: "Mon Oct 12 22:46:14 2026 /path/to/command" (lstart always has 5 fields). */
export function parsePs(out: string): ProcInfo | undefined {
  const match = /^\s*(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s+\d{4})\s+(.+?)\s*$/.exec(out.split('\n')[0] ?? '');
  if (!match) return undefined;
  const startMs = Date.parse(match[1]);
  if (!Number.isFinite(startMs)) return undefined;
  return { startMs, name: basename(match[2]) };
}

/** Parent of a live process and, on Windows, when it started (FILETIME). */
export interface ProcParent {
  parent: number;
  start?: bigint;
}

/** Parent of each live process, by PID; empty if it could not be known. */
export async function readParents(platform: NodeJS.Platform = process.platform): Promise<Map<number, ProcParent>> {
  const out =
    platform === 'win32'
      ? await run('powershell.exe', [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CreationDate.ToFileTimeUtc())" }',
        ])
      : await run('ps', ['-A', '-o', 'pid=', '-o', 'ppid=']);
  return parseParents(out ?? '');
}

/** Lines "<pid> <ppid>" (ps) or "<pid> <ppid> <FILETIME of the start>" (PowerShell). */
export function parseParents(out: string): Map<number, ProcParent> {
  const parents = new Map<number, ProcParent>();
  for (const line of out.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\d+)(?:\s+(\d+))?\s*$/.exec(line);
    if (match)
      parents.set(Number(match[1]), match[3] ? { parent: Number(match[2]), start: BigInt(match[3]) } : { parent: Number(match[2]) });
  }
  return parents;
}

/**
 * `pid` is `ancestor` or a descendant of it (at most 16 levels). On Windows the parent's PID stays recorded even after
 * it ends, and it may have been reused: a "parent" that started after the child is not the real parent.
 */
export function descendsFrom(pid: number, ancestor: number, parents: ReadonlyMap<number, ProcParent>): boolean {
  let cur = pid;
  for (let depth = 0; depth <= 16; depth++) {
    if (cur === ancestor) return true;
    const node = parents.get(cur);
    if (!node || node.parent <= 0 || node.parent === cur) return false;
    const parentNode = parents.get(node.parent);
    if (node.start !== undefined && parentNode?.start !== undefined && parentNode.start > node.start) return false;
    cur = node.parent;
  }
  return false;
}
