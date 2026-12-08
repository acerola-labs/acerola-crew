// Detection of the Claude Code accounts (one config dir per account) and their metadata.
// Plain Node with no dependencies: also imported by scripts/docker-up.ts (via tsx) on the host.
// A Codex folder (CODEX_HOME, e.g. ~/.codex) also has `sessions/` and is left out (isCodexHome): the Codex accounts
// are discovered by the Codex source and join the AccountsService with `provider: 'codex'`.
//
// Privacy: from .claude.json we read ONLY the account's profile e-mail and organization
// (oauthAccount.{emailAddress, organizationName}) and the usage cache (cachedUsageUtilization);
// from the shell files, ONLY the `alias X='... claude ...'` lines (and `alias X='... codex ...'`, for the Codex
// accounts: see sources/codex/accounts.ts). Credentials are never read and none of this goes to the log.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Provider } from '../../shared/types.type';
import { tr } from '../../shared/i18n.module';
import { isWsl, WSL_MOUNTS } from '../wsl.module';

/** A detected account (one config folder) with the data the UI shows for it. */
export interface DetectedAccount {
  id: string;
  /** Tool of the account; absent = 'claude' (detectAccounts only returns Claude Code accounts). */
  provider?: Provider;
  configDir: string;
  short: string;
  name: string;
  email?: string;
  organization?: string;
  plan?: string;
  color: string;
  cachedUsage?: unknown;
}

/** Fixed, clearly distinct palette, assigned in the stable order of the accounts. */
export const ACCOUNT_COLORS = ['#f08a3c', '#4aa8e8', '#5cc97b', '#a77bf3', '#f06fa0'] as const;

const RC_FILES = ['.zshrc', '.bashrc', '.zprofile', '.bash_profile'];

/** Override coming from CREW_ACCOUNTS (the host passes the ready metadata to the container). */
export interface AccountOverride {
  id?: string;
  /** Tool of the account; absent = 'claude'. The Codex ones stay out of the Claude Code account discovery. */
  provider?: Provider;
  configDir?: string;
  mountDir?: string;
  short?: string;
  name?: string;
  email?: string;
  organization?: string;
  plan?: string;
  color?: string;
  cachedUsage?: unknown;
}

/** A shell alias that launches the tool, with the account folder it points to (if any). */
export interface ClaudeAlias {
  /** Alias name, as typed in the shell (e.g. "d"). */
  name: string;
  /**
   * Absolute folder from the alias variable (CLAUDE_CONFIG_DIR; in Codex, CODEX_HOME); absent = default account
   * ($HOME/.claude; in Codex, its default folder).
   */
  configDir?: string;
}

function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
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

function isDir(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** Names of the subfolders (and links) of a folder; unreadable or missing = none. */
function listDirs(target: string): string[] {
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
function hasClaudeLayout(target: string): boolean {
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

/** Parses CREW_ACCOUNTS (a JSON list of account overrides); anything invalid gives an empty list. */
export function parseAccountOverrides(raw: string | undefined): AccountOverride[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is AccountOverride => !!entry && typeof entry === 'object' && !Array.isArray(entry));
  } catch {
    return [];
  }
}

/** Overrides of the Claude Code accounts (without `provider` or with 'claude'); the Codex ones stay with their source. */
function claudeOverrides(raw: string | undefined): AccountOverride[] {
  return parseAccountOverrides(raw).filter((entry) => entry.provider === undefined || entry.provider === 'claude');
}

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

/**
 * Windows Claude Code config dirs seen from WSL: `<mounts>/<drive>/Users/<profile>/.claude*` with `projects/`
 * or `sessions/`. Outside WSL, none. Only for OBSERVING: the installers (hooks, mod, statusline) use
 * discoverClaudeDirs and never write to the Windows Claude Code.
 */
export function discoverWindowsClaudeDirs(env: NodeJS.ProcessEnv = process.env, mounts: string = WSL_MOUNTS): string[] {
  if (!isWsl(env)) return [];
  const found: string[] = [];
  for (const drive of listDirs(mounts).filter((name) => /^[a-z]$/.test(name))) {
    const users = join(mounts, drive, 'Users');
    for (const profile of listDirs(users)) {
      for (const name of listDirs(join(users, profile))) {
        const candidate = join(users, profile, name);
        if (name.startsWith('.claude') && isClaudeDir(candidate)) found.push(candidate);
      }
    }
  }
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

function scanClaudeDirs(env: NodeJS.ProcessEnv, home: string): { dirs: string[]; codex: string[] } {
  const codex: string[] = [];
  /** Keeps the folder unless it is a Codex one (in which case it is noted in `codex`). */
  const notCodex = (target: string) => {
    if (!isCodexHome(target)) return true;
    codex.push(target);
    return false;
  };
  const unique = (list: string[]) => [...new Set(list)];

  const override = splitList(env.CREW_CLAUDE_DIRS);
  if (override.length) {
    const dirs = unique(override.map((item) => expandHome(item, home)));
    return { dirs: dirs.filter(notCodex), codex };
  }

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
  for (const item of splitList(env.CLAUDE_CONFIG_DIR)) {
    const abs = expandHome(item, home);
    if (isDir(abs) && notCodex(abs)) found.push(abs);
  }
  for (const accountOverride of claudeOverrides(env.CREW_ACCOUNTS)) {
    if (typeof accountOverride.mountDir !== 'string') continue;
    if (hasClaudeLayout(accountOverride.mountDir) && notCodex(accountOverride.mountDir))
      found.push(expandHome(accountOverride.mountDir, home));
  }
  const dirs = unique(found.map((item) => expandHome(item, home)));
  dirs.sort((first, second) => {
    const rankFirst = isDefaultDir(first, home) ? 0 : 1;
    const rankSecond = isDefaultDir(second, home) ? 0 : 1;
    return rankFirst - rankSecond || first.localeCompare(second);
  });
  return { dirs, codex: unique(codex.map((item) => expandHome(item, home))) };
}

const ALIAS_RE = /^\s*alias\s+([A-Za-z0-9_][A-Za-z0-9_.-]*)=(?:'([^']*)'|"((?:[^"\\]|\\.)*)")\s*(?:#.*)?$/;
/** What identifies the alias of each tool: the command invoked and the variable with the account folder. */
const ALIAS_TOOLS: Record<'claude' | 'codex', { invokes: RegExp; dir: RegExp }> = {
  claude: {
    invokes: /(?:^|[\s;&|(])(?:[\w.~/-]*\/)?claude(?=$|[\s;&|)])/,
    dir: /\bCLAUDE_CONFIG_DIR=(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/,
  },
  codex: {
    invokes: /(?:^|[\s;&|(])(?:[\w.~/-]*\/)?codex(?=$|[\s;&|)])/,
    dir: /\bCODEX_HOME=(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/,
  },
};

/**
 * Extracts the shell aliases that invoke the tool (`claude` or `codex`), with the account folder
 * (CLAUDE_CONFIG_DIR or CODEX_HOME). Considers ONLY `alias NAME='...'` lines (or with double quotes);
 * any other line is ignored.
 */
export function parseToolAliases(text: string, home: string, tool: 'claude' | 'codex'): ClaudeAlias[] {
  const { invokes, dir: dirRe } = ALIAS_TOOLS[tool];
  const out: ClaudeAlias[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = ALIAS_RE.exec(line);
    if (!match) continue;
    const body = match[2] ?? match[3]?.replace(/\\(.)/g, '$1') ?? '';
    if (!invokes.test(body)) continue;
    const dir = dirRe.exec(body);
    const raw = dir ? (dir[1] ?? dir[2] ?? dir[3]) : undefined;
    out.push(raw ? { name: match[1], configDir: expandHome(raw, home) } : { name: match[1] });
  }
  return out;
}

/** Aliases of the shell that invoke `claude` (see parseToolAliases). */
export function parseClaudeAliases(text: string, home: string): ClaudeAlias[] {
  return parseToolAliases(text, home, 'claude');
}

/** Reads the aliases of the tool (default: `claude`) from the user's shell startup files. */
export function readShellAliases(home: string, tool: 'claude' | 'codex' = 'claude'): ClaudeAlias[] {
  const out: ClaudeAlias[] = [];
  for (const rcFile of RC_FILES) {
    try {
      out.push(...parseToolAliases(readFileSync(join(home, rcFile), 'utf8'), home, tool));
    } catch {
      // missing or unreadable file
    }
  }
  return out;
}

/**
 * Picks the shortcut of each account: the shortest alias (up to 3 characters); tie = the first one declared. An alias without
 * a folder belongs to the default account (`defaultDir`; default $HOME/.claude).
 */
export function shortcutsByDir(aliases: ClaudeAlias[], home: string, defaultDir: string = resolve(home, '.claude')): Map<string, string> {
  const best = new Map<string, string>();
  for (const shellAlias of aliases) {
    if (shellAlias.name.length > 3) continue;
    const dir = shellAlias.configDir ?? defaultDir;
    const cur = best.get(dir);
    if (cur === undefined || shellAlias.name.length < cur.length) best.set(dir, shellAlias.name);
  }
  return new Map([...best].map(([dir, name]) => [dir, name.toUpperCase()]));
}

interface GlobalConfigInfo {
  email?: string;
  organization?: string;
  cachedUsage?: unknown;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * Organization name worth displaying. Personal accounts get an automatically generated name
 * ("<e-mail>'s Organization"), which says nothing and still shows up in English: it is left out.
 */
export function meaningfulOrganization(organization: string | undefined, email: string | undefined): string | undefined {
  if (!organization) return undefined;
  const generic = /^(.+?)['’]s organi[sz]ation$/i.exec(organization.trim());
  if (generic && (!email || generic[1].trim().toLowerCase() === email.trim().toLowerCase() || generic[1].includes('@'))) return undefined;
  return organization;
}

/**
 * Reads from the Claude Code global config ($HOME/.claude.json for the default account, <dir>/.claude.json
 * for the others) only the account identification and the usage cache. The default account of ANOTHER profile (the `.claude`
 * folder of Claude Code on Windows, seen from WSL) also keeps its copy next to the folder.
 */
export function readGlobalConfig(dir: string, home: string): GlobalConfigInfo {
  const candidates =
    basename(dir) === '.claude' ? [join(dirname(dir), '.claude.json'), join(dir, '.claude.json')] : [join(dir, '.claude.json')];
  let fallback: GlobalConfigInfo | undefined;
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const j = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      const profile = j.oauthAccount && typeof j.oauthAccount === 'object' ? (j.oauthAccount as Record<string, unknown>) : undefined;
      const cache = j.cachedUsageUtilization && typeof j.cachedUsageUtilization === 'object' ? j.cachedUsageUtilization : undefined;
      const email = str(profile?.emailAddress);
      const info: GlobalConfigInfo = {
        email,
        organization: meaningfulOrganization(str(profile?.organizationName), email),
        cachedUsage: cache,
      };
      if (profile) return info;
      fallback ??= info;
    } catch {
      // invalid JSON (still being written?): tries the next candidate
    }
  }
  return fallback ?? {};
}

function matchOverride(overrides: AccountOverride[], id: string, dir: string, home: string): AccountOverride | undefined {
  const norm = (value: unknown) => (typeof value === 'string' && value.trim() ? expandHome(value, home) : undefined);
  return (
    overrides.find((entry) => entry.id === id) ??
    overrides.find((entry) => norm(entry.mountDir) === dir) ??
    overrides.find((entry) => norm(entry.configDir) === dir)
  );
}

/** Account ids (the dir's basename), disambiguated when two dirs have the same name. */
export function accountIds(dirs: string[]): string[] {
  const seen = new Map<string, number>();
  return dirs.map((dir) => {
    const base = basename(dir) || dir;
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return occurrence === 1 ? base : `${base}~${occurrence}`;
  });
}

/**
 * One account per config dir, IN THE SAME ORDER as `dirs`.
 * `configDir` is the path for display (in Docker, the host's one, coming from CREW_ACCOUNTS).
 */
export function detectAccounts(dirs: string[], opts: { home?: string; env?: NodeJS.ProcessEnv } = {}): DetectedAccount[] {
  const env = opts.env ?? process.env;
  const home = opts.home ?? (env.HOME || homedir());
  const overrides = claudeOverrides(env.CREW_ACCOUNTS);
  const shortcuts = shortcutsByDir(readShellAliases(home), home);
  const ids = accountIds(dirs);

  const partial = dirs.map((dir, i) => {
    const id = ids[i];
    const override = matchOverride(overrides, id, resolve(dir), home);
    const cfg = readGlobalConfig(dir, home);
    return { dir, id, override, cfg, short: str(override?.short)?.slice(0, 3) ?? shortcuts.get(resolve(dir)) };
  });

  // Accounts with no detected shortcut get A, B, C... (without colliding with the shortcuts already in use).
  const used = new Set(partial.map((entry) => entry.short).filter((short): short is string => !!short));
  let next = 0;
  const fallbackShort = () => {
    for (; next < 26; next++) {
      const letter = String.fromCharCode(65 + next);
      if (!used.has(letter)) {
        used.add(letter);
        return letter;
      }
    }
    return '?';
  };

  return partial.map((entry, i) => {
    const short = entry.short ?? fallbackShort();
    const acc: DetectedAccount = {
      id: entry.id,
      configDir: str(entry.override?.configDir) ?? entry.dir,
      short,
      // An account only carries the tool's name (as the Codex one does); with several, the shortcut tells them apart.
      name: str(entry.override?.name) ?? (dirs.length > 1 ? tr('Conta {0}', [short]) : 'Claude Code'),
      color: str(entry.override?.color) ?? ACCOUNT_COLORS[i % ACCOUNT_COLORS.length],
    };
    const email = str(entry.override?.email) ?? entry.cfg.email;
    const organization = meaningfulOrganization(str(entry.override?.organization) ?? entry.cfg.organization, email);
    const plan = str(entry.override?.plan);
    const cachedUsage = entry.override?.cachedUsage ?? entry.cfg.cachedUsage;
    if (email) acc.email = email;
    if (organization) acc.organization = organization;
    if (plan) acc.plan = plan;
    if (cachedUsage !== undefined) acc.cachedUsage = cachedUsage;
    return acc;
  });
}
