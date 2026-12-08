// Finding a Node 22+ for the Codex hooks: looking `node` up on the Windows PATH and probing the versions that the shell
// of Codex and a list of candidate binaries would run.
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { win32 } from 'node:path';
import { MIN_NODE_MAJOR } from './codex-hook.config';

/** PATHEXT of Windows when the variable is not there. */
const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';
/** How long a version probe may take. */
const PROBE_TIMEOUT_MS = 10_000;

/** Runs `<bin> <args>` without a shell and returns the output (throws on failure). */
export type ExecFn = (bin: string, args: string[]) => string;

/** The version of a Node binary, or of the `node` a shell would find, as printed by `node --version`. */
export type NodeProbe = (bin: string | undefined) => string | undefined;

/** An environment variable regardless of case (on Windows a copy of process.env carries `Path`, not `PATH`). */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/** Whether the path is a file on disk. */
function isFileOnDisk(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Windows: the program PowerShell and cmd run for `name`. For each PATH folder, in order, each PATHEXT extension; the
 * first file that exists decides, even if it is a script (.cmd). An empty or relative folder does not count.
 */
export function findOnPath(name: string, env: NodeJS.ProcessEnv, isFile: (path: string) => boolean = isFileOnDisk): string | undefined {
  const extensions = (envValue(env, 'PATHEXT') || DEFAULT_PATHEXT)
    .split(';')
    .map((extension) => extension.trim().toLowerCase())
    .filter(Boolean);
  for (const raw of (envValue(env, 'PATH') ?? '').split(';')) {
    const dir = raw.trim().replace(/^"(.*)"$/, '$1');
    if (!dir || !win32.isAbsolute(dir)) continue;
    for (const extension of extensions) {
      const candidate = win32.join(dir, `${name}${extension}`);
      if (isFile(candidate)) return candidate;
    }
  }
  return undefined;
}

/** Runs a program without a shell and returns what it printed. */
function execNoShell(bin: string, args: string[]): string {
  return execFileSync(bin, args, { encoding: 'utf8', timeout: PROBE_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
}

/** The last non-empty line a program prints for the given arguments, or undefined when it fails. */
function versionLine(exec: ExecFn, bin: string, args: string[]): string | undefined {
  try {
    return exec(bin, args).trim().split(/\r?\n/).pop()?.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** What createNodeProbe needs to know about the machine. */
export interface NodeProbeOptions {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  exec?: ExecFn;
  isFile?: (path: string) => boolean;
}

/**
 * The probe of chooseNode: `probe(undefined)` = version of the `node` Codex finds when running the hook; `probe(path)` =
 * version of that binary. Always without a shell (execFileSync). macOS/Linux: the `node` of the login shell (`$SHELL -lc`,
 * or /bin/sh). Windows: the PATH `node` with PATHEXT (findOnPath), run directly; $SHELL (Git Bash defines it) does not
 * count, because Codex runs the hook in PowerShell. Failure (including a node.cmd, which does not run without a shell) = undefined.
 */
export function createNodeProbe(options: NodeProbeOptions): NodeProbe {
  const exec = options.exec ?? execNoShell;
  return (bin) => {
    if (bin) return versionLine(exec, bin, ['--version']);
    if (options.platform !== 'win32') return versionLine(exec, options.env.SHELL || '/bin/sh', ['-lc', 'node --version']);
    const found = findOnPath('node', options.env, options.isFile);
    return found ? versionLine(exec, found, ['--version']) : undefined;
  };
}

/** Major of a version as `node --version` prints it ("v24.17.0" gives 24). */
export function nodeMajor(version: string | undefined): number | undefined {
  const match = /^v?(\d+)\./.exec(version?.trim() ?? '');
  return match ? Number(match[1]) : undefined;
}

/** Whether a version printed by `node --version` is new enough for the hook. */
function isNewEnough(version: string | undefined): boolean {
  return (nodeMajor(version) ?? 0) >= MIN_NODE_MAJOR;
}

/** The outcome of choosing a Node for the hooks. */
export interface NodeChoice {
  /** The absolute path of the chosen candidate; absent when the short `node` command is used. */
  bin?: string;
  /** Version of the `node` of the shell Codex runs the hooks in. */
  login?: string;
  /** Version of the chosen candidate. */
  chosen?: string;
}

/**
 * The Node of the hooks. On macOS/Linux, Codex runs the hook through `$SHELL -lc`: a LOGIN shell, which in zsh does not read
 * .zshrc (where nvm usually is), so its `node` may be another one, and an old one. On Windows, through PowerShell (or cmd),
 * which finds `node` through the PATH. `probe(undefined)` = version of that shell's `node` (see createNodeProbe);
 * `probe(path)` = version of that binary. Shell `node` with Node 22+: `node` (a short command, it survives version
 * changes). Otherwise, the first 22+ candidate with an absolute path; none: plain `node`, with a warning.
 */
export function chooseNode(probe: NodeProbe, candidates: readonly string[]): NodeChoice {
  const login = probe(undefined);
  if (isNewEnough(login)) return { login };
  for (const bin of candidates) {
    const version = probe(bin);
    if (isNewEnough(version)) return { bin, login, chosen: version };
  }
  return { login };
}
