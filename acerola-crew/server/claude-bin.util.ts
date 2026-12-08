// Where the `claude` of Claude Code is on this computer. Used by the interactive terminal (pty/manager.ts), by the New
// agent (spawn/spawn.ts) and by the host helper (scripts/codex-bridge.ts). Plain Node, no dependencies.
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';

/** The file exists and can be executed (on Windows it is enough to exist: there is no execute permission there). */
export function isExecutableFile(file: string, platform: NodeJS.Platform = process.platform): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    if (platform !== 'win32') accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Looks for an executable in the PATH (on Windows, also with the PATHEXT extensions, if the name has none). */
export function findExecutable(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const sep = platform === 'win32' ? ';' : ':';
  const exts =
    platform === 'win32' && !extname(name)
      ? [
          '.exe',
          ...(env.PATHEXT ?? '.COM;.CMD;.BAT')
            .split(';')
            .filter(Boolean)
            .map((extension) => extension.toLowerCase()),
        ]
      : [''];
  const dirs = (env.PATH ?? env.Path ?? '').split(sep).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = resolve(dir, name + ext);
      if (isExecutableFile(file, platform)) return file;
    }
  }
  return undefined;
}

/**
 * The Claude Code executable: CREW_CLAUDE_BIN (a path, or a name looked up
 * in the PATH) or the `claude` of the PATH. undefined if it is not found.
 */
export function claudeBinFrom(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
  const set = env.CREW_CLAUDE_BIN?.trim();
  if (!set) return findExecutable('claude', env, platform);
  return /[\\/]/.test(set) ? resolve(set) : findExecutable(set, env, platform);
}

/** The `claude` that can be run: the one from claudeBinFrom, if the file exists and is executable. */
export function runnableClaudeBin(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
  const bin = claudeBinFrom(env, platform);
  return bin && isExecutableFile(bin, platform) ? bin : undefined;
}

/** How to run `claude`: program, arguments and whether the line is already escaped for cmd.exe (windowsVerbatimArguments). */
export interface ClaudeLaunch {
  file: string;
  args: string[];
  verbatim: boolean;
}

const SHIM_TARGET = /\.(exe|[cm]?js)$/i;
const DP0 = /%~?dp0%?/gi;

function readOrUndefined(file: string): Buffer | undefined {
  try {
    return readFileSync(file);
  } catch {
    return undefined;
  }
}

/**
 * The program that a Windows launcher runs, or undefined if `bin` is not a known launcher (or the target is gone):
 * - `claude.cmd` from npm: the line with `%*` ("%dp0%\..\pkg\bin\claude.exe" %*, or node with the cli.js);
 * - `claude.exe` from bun: the path (UTF-16, relative to node_modules) written in the `claude.bunx` next to it.
 */
function shimTarget(bin: string): string | undefined {
  const ext = extname(bin).toLowerCase();
  if (ext === '.cmd' || ext === '.bat') {
    const line = readOrUndefined(bin)
      ?.toString('utf8')
      .split(/\r?\n/)
      .findLast((text) => text.includes('%*'));
    if (!line) return undefined;
    const dir = dirname(bin);
    const paths = [...line.matchAll(/"([^"]+)"/g)].map((match) => match[1]).filter((target) => target.match(DP0));
    return paths
      .map((target) => join(dir, target.replace(DP0, '').replace(/[\\/]+/g, sep)))
      .findLast((candidate) => SHIM_TARGET.test(candidate) && existsSync(candidate));
  }
  if (ext === '.exe') {
    const rel = readOrUndefined(`${bin.slice(0, -ext.length)}.bunx`)
      ?.toString('utf16le')
      .split('"')[0]
      .replace(/\0/g, '')
      .trim();
    if (!rel) return undefined;
    const target = join(dirname(dirname(bin)), rel.replace(/[\\/]+/g, sep));
    return SHIM_TARGET.test(target) && existsSync(target) ? target : undefined;
  }
  return undefined;
}

/** A quoted argument for cmd.exe: `"` becomes `\"`, a `\` before quotes doubles and `%` does not expand a variable. */
function cmdArg(arg: string): string {
  let out = '"';
  let slashes = 0;
  // cmd.exe ends the command at a line break: a multi-line request becomes a single line.
  for (const character of arg.replace(/\r?\n/g, ' ')) {
    if (character === '\\') {
      slashes++;
      out += character;
      continue;
    }
    if (character === '"') out += '\\'.repeat(slashes) + '"';
    // %cd:~,% expands to nothing: it separates the % from the name, so %PATH% arrives as text.
    else if (character === '%') out += '%%cd:~,';
    slashes = 0;
    out += character;
  }
  return `${out}${'\\'.repeat(slashes)}"`;
}

/**
 * How to run `bin` with `args`. The npm and bun launchers on Windows become the real program: without cmd.exe in the
 * middle, the request goes through whole (with line breaks) and the PID of the opened process is the Claude Code one (the
 * same as the session registry). An unknown .cmd/.bat runs through cmd.exe, with each part in quotes, without letting it
 * interpret &, |, %, ! or the quotes of the user's text (so a multi-line request arrives on a single line).
 */
export function claudeLaunch(bin: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): ClaudeLaunch {
  const target = shimTarget(bin);
  if (target && /\.exe$/i.test(target)) return { file: target, args: [...args], verbatim: false };
  if (target) {
    // The cli.js of the npm package: the node.exe next to the launcher (as the .cmd itself would) or the one that runs Crew.
    const local = join(dirname(bin), 'node.exe');
    return { file: existsSync(local) ? local : process.execPath, args: [target, ...args], verbatim: false };
  }
  if (/\.(cmd|bat)$/i.test(bin)) {
    return {
      file: env.ComSpec ?? 'cmd.exe',
      args: ['/d', '/v:off', '/s', '/c', `"${[bin, ...args].map(cmdArg).join(' ')}"`],
      verbatim: true,
    };
  }
  return { file: bin, args: [...args], verbatim: false };
}
