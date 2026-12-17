// Questions about folders: is it a Claude Code config dir, a Codex home, the default account folder.
// Plain Node with no dependencies: also imported by scripts/docker-up.ts (via tsx) on the host.
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Comma-separated list as trimmed, non-empty entries. */
export function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** The trimmed string when it is a non-blank string; otherwise undefined. */
export function trimmed(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Expands `~`, `$HOME` and `${HOME}` and returns the absolute path without a trailing slash. */
export function expandHome(input: string, home: string): string {
  const expanded = input
    .trim()
    .replace(/^~(?=[\\/]|$)/, home)
    .replace(/\$\{HOME\}|\$HOME\b/g, home);
  const abs = resolve(expanded);
  return abs.length > 1 ? abs.replace(/\/+$/, '') : abs;
}

/** Whether the path is a folder (missing or unreadable = false). */
export function isDir(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** Names of the subfolders (and links) of a folder; unreadable or missing = none. */
export function listDirs(target: string): string[] {
  try {
    return readdirSync(target, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function isFile(target: string): boolean {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

/** Year folder (YYYY) inside sessions/: Codex stores its rollouts in sessions/YYYY/MM/DD/. */
const YEAR_DIR = /^\d{4}$/;

/**
 * Is the folder a Codex one (a CODEX_HOME, e.g. ~/.codex)? It also has `sessions/`; without this check it would become an
 * empty Claude Code account and the watcher would read `sessions/` as the session registry. Only markers that Claude Code
 * never writes, checked by EXISTENCE (nothing is opened, neither `auth.json` nor `config.toml`):
 * - `sessions/YYYY/` (rollouts by date; Claude Code keeps `sessions/<pid>.json` directly in there);
 * - `thread-writer-locks/` or `archived_sessions/`;
 * - `config.toml` or `auth.json`.
 * With `projects/` (which Codex does not create) it is always Claude Code: no account that already worked stops counting.
 * A missing or empty folder is not Codex.
 */
export function isCodexHome(target: string): boolean {
  if (isDir(join(target, 'projects'))) return false;
  if (isDir(join(target, 'thread-writer-locks')) || isDir(join(target, 'archived_sessions'))) return true;
  if (isFile(join(target, 'config.toml')) || isFile(join(target, 'auth.json'))) return true;
  try {
    return readdirSync(join(target, 'sessions'), { withFileTypes: true }).some((entry) => entry.isDirectory() && YEAR_DIR.test(entry.name));
  } catch {
    return false;
  }
}

/** Has the look of a Claude Code config dir (`projects/` or `sessions/`), without checking whether it is Codex. */
export function hasClaudeLayout(target: string): boolean {
  return isDir(join(target, 'projects')) || isDir(join(target, 'sessions'));
}

/** Claude Code config dir: `projects/` or `sessions/`, and not a Codex folder. */
export function isClaudeDir(target: string): boolean {
  return hasClaudeLayout(target) && !isCodexHome(target);
}

/** Is the folder the default Claude Code account folder (`$HOME/.claude`)? */
export function isDefaultDir(dir: string, home: string): boolean {
  return resolve(dir) === resolve(home, '.claude');
}
