// Detection of the Claude Code accounts (one config dir per account) and their metadata.
// Plain Node with no dependencies: also imported by scripts/docker-up.ts (via tsx) on the host.
// A Codex folder (CODEX_HOME, e.g. ~/.codex) also has `sessions/` and is left out (isCodexHome): the Codex accounts
// are discovered by the Codex source and join the AccountsService with `provider: 'codex'`.
//
// Privacy: from .claude.json we read ONLY the account's profile e-mail and organization
// (oauthAccount.{emailAddress, organizationName}) and the usage cache (cachedUsageUtilization);
// from the shell files, ONLY the `alias X='... claude ...'` lines (and `alias X='... codex ...'`, for the Codex
// accounts: see sources/codex/accounts.ts). Credentials are never read and none of this goes to the log.
//
// The pieces live in `detect/`; this file builds the accounts and re-exports what others import.
import { homedir } from 'node:os';
import { basename, resolve } from 'node:path';
import type { Provider } from '../../shared/types.type';
import { tr } from '../../shared/i18n.module';
import { parseAccountOverrides, claudeOverrides, matchOverride, type AccountOverride } from './detect/overrides.util';
import { readShellAliases, shortcutsByDir } from './detect/aliases.util';
import { trimmed } from './detect/dirs.util';
import { meaningfulOrganization, readGlobalConfig } from './detect/global-config.util';

export { discoverClaudeDirs, codexDirsRefused, discoverWindowsClaudeDirs, discoverObservedClaudeDirs } from './detect/discover.module';
export { expandHome, isCodexHome, isClaudeDir, isDefaultDir } from './detect/dirs.util';
export { parseAccountOverrides, type AccountOverride } from './detect/overrides.util';
export { parseToolAliases, parseClaudeAliases, readShellAliases, shortcutsByDir, type ClaudeAlias } from './detect/aliases.util';
export { meaningfulOrganization, readGlobalConfig } from './detect/global-config.util';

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

/** What is known about a config dir before its shortcut is settled. */
interface Candidate {
  dir: string;
  id: string;
  override: AccountOverride | undefined;
  cfg: ReturnType<typeof readGlobalConfig>;
  short: string | undefined;
}

/** Where the accounts are detected: the home folder and the shortcuts found in the shell files. */
interface DetectionContext {
  home: string;
  overrides: AccountOverride[];
  shortcuts: Map<string, string>;
}

function candidateOf(dir: string, id: string, context: DetectionContext): Candidate {
  const override = matchOverride(context.overrides, { id, dir: resolve(dir) }, context.home);
  const cfg = readGlobalConfig(dir);
  return { dir, id, override, cfg, short: trimmed(override?.short)?.slice(0, 3) ?? context.shortcuts.get(resolve(dir)) };
}

/** Hands out A, B, C... for the accounts with no detected shortcut, without colliding with the ones already in use. */
function createFallbackShort(used: Set<string>): () => string {
  let next = 0;
  return () => {
    for (; next < 26; next++) {
      const letter = String.fromCharCode(65 + next);
      if (!used.has(letter)) {
        used.add(letter);
        return letter;
      }
    }
    return '?';
  };
}

/** The optional fields of an account: the override wins over what the global config says. */
function optionalFields(candidate: Candidate): Partial<DetectedAccount> {
  const { override, cfg } = candidate;
  const email = trimmed(override?.email) ?? cfg.email;
  const organization = meaningfulOrganization(trimmed(override?.organization) ?? cfg.organization, email);
  const plan = trimmed(override?.plan);
  const cachedUsage = override?.cachedUsage ?? cfg.cachedUsage;
  return {
    ...(email ? { email } : {}),
    ...(organization ? { organization } : {}),
    ...(plan ? { plan } : {}),
    ...(cachedUsage !== undefined ? { cachedUsage } : {}),
  };
}

function accountOf(candidate: Candidate, position: { index: number; total: number; short: string }): DetectedAccount {
  const { override } = candidate;
  const { index, total, short } = position;
  return {
    id: candidate.id,
    configDir: trimmed(override?.configDir) ?? candidate.dir,
    short,
    // An account only carries the tool's name (as the Codex one does); with several, the shortcut tells them apart.
    name: trimmed(override?.name) ?? (total > 1 ? tr('Conta {0}', [short]) : 'Claude Code'),
    color: trimmed(override?.color) ?? ACCOUNT_COLORS[index % ACCOUNT_COLORS.length],
    ...optionalFields(candidate),
  };
}

/**
 * One account per config dir, IN THE SAME ORDER as `dirs`.
 * `configDir` is the path for display (in Docker, the host's one, coming from CREW_ACCOUNTS).
 */
export function detectAccounts(dirs: string[], opts: { home?: string; env?: NodeJS.ProcessEnv } = {}): DetectedAccount[] {
  const env = opts.env ?? process.env;
  const home = opts.home ?? (env.HOME || homedir());
  const context: DetectionContext = {
    home,
    overrides: claudeOverrides(env.CREW_ACCOUNTS),
    shortcuts: shortcutsByDir(readShellAliases(home), home),
  };
  const ids = accountIds(dirs);
  const candidates = dirs.map((dir, i) => candidateOf(dir, ids[i], context));

  const used = new Set(candidates.map((entry) => entry.short).filter((short): short is string => !!short));
  const fallbackShort = createFallbackShort(used);
  return candidates.map((candidate, index) =>
    accountOf(candidate, { index, total: dirs.length, short: candidate.short ?? fallbackShort() }),
  );
}
