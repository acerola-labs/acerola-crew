// Codex accounts: one CODEX_HOME folder per account (~/.codex, ~/.codex-trabalho...). Pure Node, without server
// dependencies: it is also imported by scripts/docker-up.ts (via tsx) on the host.
//
// Discovery: CREW_CODEX_DIRS (comma-separated list) replaces everything; otherwise CODEX_HOME and `$HOME/.codex*` that
// look like a Codex folder (isCodexHome). Account letter: the shell alias `alias x='CODEX_HOME=... codex'` (without
// CODEX_HOME = the default folder); without an alias, a derived letter that does not collide with Claude Code's. Color:
// from the accounts' palette, without repeating Claude Code's. Name: "Codex" (or "Codex X" with more than one account).
// The plan comes later, from the session files (rate_limits.plan_type).
//
// Privacy: it NEVER reads `auth.json` or `config.toml` (it only checks that they exist, in isCodexHome); from the shell
// files, only the `alias X='... codex ...'` lines. In Docker the host sends everything ready in CREW_ACCOUNTS
// (`provider: 'codex'`, with the host's `configDir`: that is where `codex queue` runs).
import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import {
  ACCOUNT_COLORS,
  accountIds,
  expandHome,
  isCodexHome,
  parseAccountOverrides,
  readShellAliases,
  shortcutsByDir,
  type AccountOverride,
  type DetectedAccount,
} from '../../accounts/detect.module';

function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function isDir(dirPath: string): boolean {
  try {
    return statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Default Codex folder: CODEX_HOME or $HOME/.codex. */
export function defaultCodexHome(env: NodeJS.ProcessEnv, home: string): string {
  const raw = env.CODEX_HOME?.trim();
  return raw ? expandHome(raw, home) : join(home, '.codex');
}

/**
 * Codex folders observed. CREW_CODEX_DIRS (comma-separated list) replaces the detection and counts as given (it only
 * has to exist: a newly created account has no sessions yet). Otherwise: CODEX_HOME and `$HOME/.codex*` that pass
 * isCodexHome. Stable order: the default one first, then alphabetical.
 */
export function discoverCodexDirs(env: NodeJS.ProcessEnv = process.env, home: string = env.HOME || homedir()): string[] {
  const override = splitList(env.CREW_CODEX_DIRS);
  if (override.length) return [...new Set(override.map((entry) => expandHome(entry, home)))].filter(isDir);
  const found: string[] = [];
  const main = defaultCodexHome(env, home);
  if (isCodexHome(main)) found.push(main);
  try {
    for (const ent of readdirSync(home, { withFileTypes: true })) {
      if (!ent.name.startsWith('.codex')) continue;
      if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
      const dirPath = join(home, ent.name);
      if (isCodexHome(dirPath)) found.push(dirPath);
    }
  } catch {
    // $HOME unreadable (e.g. a container without a home)
  }
  const dirs = [...new Set(found.map((entry) => expandHome(entry, home)))];
  dirs.sort((left, right) => (left === main ? 0 : 1) - (right === main ? 0 : 1) || left.localeCompare(right));
  return dirs;
}

/** Codex account overrides from CREW_ACCOUNTS (sent by the host, in Docker). */
export function codexOverrides(raw: string | undefined): AccountOverride[] {
  return parseAccountOverrides(raw).filter((override) => override.provider === 'codex');
}

function matchOverride(overrides: AccountOverride[], id: string, dir: string, home: string): AccountOverride | undefined {
  const norm = (value: unknown) => (typeof value === 'string' && value.trim() ? expandHome(value, home) : undefined);
  return (
    overrides.find((override) => norm(override.mountDir) === dir) ??
    overrides.find((override) => norm(override.configDir) === dir) ??
    overrides.find((override) => override.id === id)
  );
}

/** Candidate letters of an account without an alias: the initial of the suffix (".codex-trabalho" → T), X, Y, Z... and then the alphabet. */
function letterCandidates(dir: string): string[] {
  const suffix = /^\.?codex[-_.]+([A-Za-z])/i.exec(basename(dir))?.[1]?.toUpperCase();
  const out = suffix ? [suffix] : [];
  out.push('X', 'Y', 'Z', 'W', 'V', 'U');
  for (let i = 0; i < 26; i++) out.push(String.fromCharCode(65 + i));
  return out;
}

/** Options for detectCodexAccounts: home and env overrides, and what Claude Code's accounts already took. */
export interface CodexDetectOptions {
  home?: string;
  env?: NodeJS.ProcessEnv;
  /** Letters and colors already used by the Claude Code accounts (not repeated). */
  taken?: { shorts?: Iterable<string>; colors?: Iterable<string> };
}

/**
 * One account per Codex folder, IN THE SAME ORDER as `dirs`. `configDir` is the path for display and for the `codex
 * queue` (in Docker, the host's one, from CREW_ACCOUNTS). No e-mail (it does not come out without reading credentials)
 * and no plan (it comes from the session files).
 */
export function detectCodexAccounts(dirs: string[], opts: CodexDetectOptions = {}): DetectedAccount[] {
  const env = opts.env ?? process.env;
  const home = opts.home ?? (env.HOME || homedir());
  const overrides = codexOverrides(env.CREW_ACCOUNTS);
  const shortcuts = shortcutsByDir(readShellAliases(home, 'codex'), home, defaultCodexHome(env, home));
  const ids = accountIds(dirs);
  const usedShorts = new Set([...(opts.taken?.shorts ?? [])].map((letter) => letter.toUpperCase()));
  const usedColors = new Set(opts.taken?.colors ?? []);

  const partial = dirs.map((dir, i) => {
    const override = matchOverride(overrides, ids[i], resolve(dir), home);
    const short = str(override?.short)?.slice(0, 3) ?? shortcuts.get(resolve(dir));
    return { dir, id: str(override?.id) ?? ids[i], override, short: short && !usedShorts.has(short.toUpperCase()) ? short : undefined };
  });
  for (const entry of partial) if (entry.short) usedShorts.add(entry.short.toUpperCase());

  return partial.map((entry) => {
    const short = entry.short ?? letterCandidates(entry.dir).find((letter) => !usedShorts.has(letter)) ?? '?';
    usedShorts.add(short.toUpperCase());
    let color = str(entry.override?.color);
    if (!color) {
      color = ACCOUNT_COLORS.find((candidate) => !usedColors.has(candidate)) ?? ACCOUNT_COLORS[usedColors.size % ACCOUNT_COLORS.length];
      usedColors.add(color);
    }
    const acc: DetectedAccount = {
      id: entry.id,
      provider: 'codex',
      configDir: str(entry.override?.configDir) ?? entry.dir,
      short,
      name: str(entry.override?.name) ?? (dirs.length > 1 ? `Codex ${short}` : 'Codex'),
      color,
    };
    const plan = str(entry.override?.plan);
    if (plan) acc.plan = plan;
    return acc;
  });
}

const PLAN_NAMES: Record<string, string> = {
  free: 'Free',
  go: 'Go',
  plus: 'Plus',
  pro: 'Pro',
  prolite: 'Pro Lite',
  promax: 'Pro Max',
  team: 'Team',
  business: 'Business',
  enterprise: 'Enterprise',
  edu: 'Edu',
  edu_plus: 'Edu Plus',
  edu_pro: 'Edu Pro',
};

/** Codex's `rate_limits.plan_type` ("plus", "pro", "self_serve_business_usage_based"...) made readable for display. */
export function codexPlanLabel(raw: unknown): string | undefined {
  const value = str(raw)?.toLowerCase();
  if (!value || value === 'unknown') return undefined;
  if (PLAN_NAMES[value]) return PLAN_NAMES[value];
  return value
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ')
    .slice(0, 40);
}
