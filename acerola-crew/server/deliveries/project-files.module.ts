// Files of a project, for the `@` of the message box: the paths (relative to the project folder) the person can cite in a
// message. Names only: nothing is read. In a git repository, the list is git's own (tracked and new files, without what
// .gitignore removes); outside one, a short walk through the folder, without hidden folders or dependency folders
// (and, with the session open in the personal folder, without the folders the system protects nor its hidden files).
// Nothing that looks like a secret gets into the list. The server (Node mode) or the host helper
// (scripts/codex-bridge.ts) produces the list, and the helper only lists project folders that some account knows.
// Plain Node with no dependencies: it is also imported by the host helper (via tsx).
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { tr } from '../../shared/i18n.module';

/** How many paths a list takes (what goes beyond it is left out, with `truncated`). */
export const PROJECT_FILES_MAX = 20_000;
/** Maximum folder depth of the walk made outside a git repository. */
export const WALK_MAX_DEPTH = 4;
/** Maximum number of folders the walk made outside a git repository reads. */
export const WALK_MAX_DIRS = 1_500;

/** The file list of a project, and whether it was cut short. */
export interface ProjectFiles {
  /** Paths relative to the project folder, with `/`. */
  files: string[];
  /** There were more than fit in the list. */
  truncated: boolean;
}

/** Folders and names that are not offered for citation: keys, credentials, environment files. */
const SECRET_DIRS = /(^|\/)(\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.docker|\.password-store|Keychains)(\/|$)/i;
const SECRET_NAMES =
  /(^|\/)(\.env[^/]*|\.netrc|\.npmrc|\.pypirc|id_(rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\.(pem|key|p12|pfx|keystore|jks|kdbx))$/i;
/** Outside git, folders that only add bulk. */
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'venv', '__pycache__', 'Library', 'Applications']);
/**
 * With the session open in the personal folder, the folders of it that macOS protects (it asks before letting a program
 * open them, and the reading stays stuck until the answer) and the media ones: one does not enter them.
 */
const HOME_SKIP_DIRS = new Set(['Desktop', 'Documents', 'Downloads', 'Movies', 'Music', 'Pictures', 'Public']);

/** Whether a relative path looks like a secret (credentials or an environment file), so it is never listed. */
export function looksSecret(relPath: string): boolean {
  return SECRET_DIRS.test(relPath) || SECRET_NAMES.test(relPath);
}

/** The git list (tracked and new, without the ignored ones), or undefined if the folder is not from a repository (or there is no git). */
function gitFiles(root: string): string[] | undefined {
  try {
    const out = execFileSync('git', ['-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      timeout: 5_000,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.toString('utf8').split('\0').filter(Boolean);
  } catch {
    return undefined;
  }
}

interface DirEntry {
  name: string;
  isDirectory(): boolean;
  isFile(): boolean;
}

/** Reads and sorts the entries of a folder by name; undefined when it cannot be read. */
function readSortedEntries(readdir: (dir: string) => DirEntry[], dir: string): DirEntry[] | undefined {
  let entries: DirEntry[];
  try {
    entries = readdir(dir);
  } catch {
    return undefined;
  }
  return entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
}

/** Where a folder sits in the walk: its depth and whether the walk started in the personal folder. */
interface WalkContext {
  depth: number;
  atHome: boolean;
}

/** Whether a folder entry is worth descending into (not hidden, not in SKIP_DIRS, not a protected folder at home). */
function descendable(entry: DirEntry, context: WalkContext): boolean {
  return (
    entry.isDirectory() &&
    !entry.name.startsWith('.') &&
    !SKIP_DIRS.has(entry.name) &&
    !(context.depth === 0 && context.atHome && HOME_SKIP_DIRS.has(entry.name))
  );
}

/** Splits the entries of the folder `rel` into the file paths to list and the folder paths to visit next. */
function splitEntries(entries: DirEntry[], rel: string, context: WalkContext): { files: string[]; dirs: string[] } {
  const files: string[] = [];
  const dirs: string[] = [];
  for (const entry of entries) {
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    // In the personal folder, hidden files are computer configuration, not the project's.
    if (entry.isFile() && !(context.atHome && entry.name.startsWith('.'))) files.push(path);
    else if (descendable(entry, context)) dirs.push(path);
  }
  return { files, dirs };
}

/** Breadth-first walk (the shallower files first), without hidden folders nor those in SKIP_DIRS, with limits. */
function walkFiles(root: string, readdir: (dir: string) => DirEntry[], max: number, home: string): string[] {
  const out: string[] = [];
  const atHome = samePath(root, home);
  let level = [''];
  let dirs = 0;
  for (let depth = 0; depth <= WALK_MAX_DEPTH && level.length; depth++) {
    const next: string[] = [];
    for (const rel of level) {
      if (out.length > max || ++dirs > WALK_MAX_DIRS) return out;
      const entries = readSortedEntries(readdir, rel ? join(root, rel) : root);
      if (!entries) continue;
      const found = splitEntries(entries, rel, { depth, atHome });
      for (const file of found.files) out.push(file);
      for (const dir of found.dirs) next.push(dir);
    }
    level = next;
  }
  return out;
}

/** Injection points and limits for listProjectFiles (the defaults read the real folder; tests replace them). */
export interface ListOptions {
  git?: (root: string) => string[] | undefined;
  readdir?: (dir: string) => DirEntry[];
  isDirectory?: (path: string) => boolean;
  max?: number;
  /** The personal folder of whoever runs (default: the system one). */
  home?: string;
}

/** Same folder, with `/` or `\` and with or without a trailing slash. */
function samePath(pathA: string, pathB: string): boolean {
  return pathA.replace(/\\/g, '/').replace(/\/+$/, '') === pathB.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** Absolute path of a project folder, on POSIX (`/…`) or on Windows (`C:\…`), without `..`. */
function validProjectRoot(root: string): boolean {
  if (!root || root.includes('\0')) return false;
  const norm = root.replace(/\\/g, '/');
  if (/(^|\/)\.\.(\/|$)/.test(norm)) return false;
  return norm.startsWith('/') || /^[A-Za-z]:\//.test(norm);
}

/** Whether the project folder exists (a failing check counts as missing). */
function folderExists(root: string, isDirectory: (path: string) => boolean): boolean {
  try {
    return isDirectory(root);
  } catch {
    return false;
  }
}

/** Normalizes the listed paths, dropping empty, absolute and secret-looking ones, and cuts the list at `max`. */
function citablePaths(listed: string[], max: number): ProjectFiles {
  const files: string[] = [];
  let truncated = false;
  for (const raw of listed) {
    const path = raw.replace(/\\/g, '/');
    if (!path || path.startsWith('/') || looksSecret(path)) continue;
    if (files.length >= max) {
      truncated = true;
      break;
    }
    files.push(path);
  }
  return { files, truncated };
}

/** The files that can be cited in the project at `root` (absolute path of a folder), or the reason for not listing. */
export function listProjectFiles(root: string, opts: ListOptions = {}): ProjectFiles | { error: string } {
  if (!validProjectRoot(root)) return { error: tr('caminho inválido') };
  const isDirectory = opts.isDirectory ?? ((target: string) => statSync(target).isDirectory());
  if (!folderExists(root, isDirectory)) return { error: tr('pasta do projeto não encontrada') };
  const max = opts.max ?? PROJECT_FILES_MAX;
  const home = (opts.home ?? homedir()).replace(/[/\\]+$/, '');
  const listed =
    (opts.git ?? gitFiles)(root) ?? walkFiles(root, opts.readdir ?? ((dir) => readdirSync(dir, { withFileTypes: true })), max, home);
  return citablePaths(listed, max);
}
