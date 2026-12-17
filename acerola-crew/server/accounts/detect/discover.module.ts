// Discovery of the Claude Code config dirs (one per account).
// A Codex folder is left out everywhere (isCodexHome): the Codex accounts are discovered by the Codex source.
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isWsl, WSL_MOUNTS } from '../../wsl.module';
import { expandHome, hasClaudeLayout, isClaudeDir, isCodexHome, isDefaultDir, isDir, listDirs, splitList } from './dirs.util';
import { claudeOverrides } from './overrides.util';

/**
 * Observed config dirs. CREW_CLAUDE_DIRS (comma-separated list) replaces everything;
 * otherwise: `$HOME/.claude*` directories with `projects/` or `sessions/`, plus CLAUDE_CONFIG_DIR
 * (also accepts a list) and the `mountDir` values from CREW_ACCOUNTS that exist.
 * On every path, Codex folders are left out (isCodexHome; see codexDirsRefused).
 * Stable order: the default account first, then alphabetical.
 */
export function discoverClaudeDirs(env: NodeJS.ProcessEnv = process.env, home: string = env.HOME || homedir()): string[] {
  return scanClaudeDirs(env, home).dirs;
}

/**
 * Folders that the Claude Code account discovery found (or received from CREW_CLAUDE_DIRS,
 * CLAUDE_CONFIG_DIR or CREW_ACCOUNTS) and refused for being Codex folders: to warn whoever listed them.
 */
export function codexDirsRefused(env: NodeJS.ProcessEnv = process.env, home: string = env.HOME || homedir()): string[] {
  return scanClaudeDirs(env, home).codex;
}

/** `.claude*` config dirs of the profiles of one Windows drive mounted in WSL. */
function windowsClaudeDirsOfDrive(mounts: string, drive: string): string[] {
  const users = join(mounts, drive, 'Users');
  const found: string[] = [];
  for (const profile of listDirs(users)) {
    for (const name of listDirs(join(users, profile))) {
      const candidate = join(users, profile, name);
      if (name.startsWith('.claude') && isClaudeDir(candidate)) found.push(candidate);
    }
  }
  return found;
}

/**
 * Windows Claude Code config dirs seen from WSL: `<mounts>/<drive>/Users/<profile>/.claude*` with `projects/`
 * or `sessions/`. Outside WSL, none. Only for OBSERVING: the installers (hooks, mod, statusline) use
 * discoverClaudeDirs and never write to the Windows Claude Code.
 */
export function discoverWindowsClaudeDirs(env: NodeJS.ProcessEnv = process.env, mounts: string = WSL_MOUNTS): string[] {
  if (!isWsl(env)) return [];
  const found = listDirs(mounts)
    .filter((name) => /^[a-z]$/.test(name))
    .flatMap((drive) => windowsClaudeDirsOfDrive(mounts, drive));
  return found.sort((first, second) => first.localeCompare(second));
}

/**
 * Config dirs that the SERVER observes: those from discoverClaudeDirs and, on WSL, the Windows Claude Code ones
 * (discoverWindowsClaudeDirs). CREW_CLAUDE_DIRS still replaces everything.
 */
export function discoverObservedClaudeDirs(
  env: NodeJS.ProcessEnv = process.env,
  home: string = env.HOME || homedir(),
  mounts: string = WSL_MOUNTS,
): string[] {
  const dirs = discoverClaudeDirs(env, home);
  if (splitList(env.CREW_CLAUDE_DIRS).length) return dirs;
  return [...new Set([...dirs, ...discoverWindowsClaudeDirs(env, mounts)])];
}

const unique = (list: string[]) => [...new Set(list)];

/** Folders directly in $HOME that look like Claude Code config dirs (`.claude*` with `projects/` or `sessions/`). */
function homeClaudeDirs(home: string, notCodex: (target: string) => boolean): string[] {
  const found: string[] = [];
  try {
    for (const ent of readdirSync(home, { withFileTypes: true })) {
      if (!ent.name.startsWith('.claude')) continue;
      if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
      const entryPath = join(home, ent.name);
      if (hasClaudeLayout(entryPath) && notCodex(entryPath)) found.push(entryPath);
    }
  } catch {
    // unreadable $HOME (e.g. a container without a home): carries on with the other sources
  }
  return found;
}

/** Folders from CLAUDE_CONFIG_DIR (a list is accepted) that exist. */
function envClaudeDirs(env: NodeJS.ProcessEnv, home: string, notCodex: (target: string) => boolean): string[] {
  const found: string[] = [];
  for (const item of splitList(env.CLAUDE_CONFIG_DIR)) {
    const abs = expandHome(item, home);
    if (isDir(abs) && notCodex(abs)) found.push(abs);
  }
  return found;
}

/** The `mountDir` values of CREW_ACCOUNTS that have the Claude Code layout. */
function mountedClaudeDirs(env: NodeJS.ProcessEnv, home: string, notCodex: (target: string) => boolean): string[] {
  const found: string[] = [];
  for (const accountOverride of claudeOverrides(env.CREW_ACCOUNTS)) {
    if (typeof accountOverride.mountDir !== 'string') continue;
    if (hasClaudeLayout(accountOverride.mountDir) && notCodex(accountOverride.mountDir))
      found.push(expandHome(accountOverride.mountDir, home));
  }
  return found;
}

function scanClaudeDirs(env: NodeJS.ProcessEnv, home: string): { dirs: string[]; codex: string[] } {
  const codex: string[] = [];
  /** Keeps the folder unless it is a Codex one (in which case it is noted in `codex`). */
  const notCodex = (target: string) => {
    if (!isCodexHome(target)) return true;
    codex.push(target);
    return false;
  };

  const override = splitList(env.CREW_CLAUDE_DIRS);
  if (override.length) {
    const dirs = unique(override.map((item) => expandHome(item, home)));
    return { dirs: dirs.filter(notCodex), codex };
  }

  // The order of the sources matters (it is the order the folders are checked and noted).
  const found = [...homeClaudeDirs(home, notCodex), ...envClaudeDirs(env, home, notCodex), ...mountedClaudeDirs(env, home, notCodex)];
  const dirs = unique(found.map((item) => expandHome(item, home)));
  dirs.sort((first, second) => {
    const rankFirst = isDefaultDir(first, home) ? 0 : 1;
    const rankSecond = isDefaultDir(second, home) ? 0 : 1;
    return rankFirst - rankSecond || first.localeCompare(second);
  });
  return { dirs, codex: unique(codex.map((item) => expandHome(item, home))) };
}
