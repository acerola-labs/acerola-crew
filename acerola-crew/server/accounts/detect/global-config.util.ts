// Reading of the Claude Code global config (.claude.json): only the account identification and the usage cache.
// Privacy: credentials are never read and none of this goes to the log.
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { trimmed } from './dirs.util';

interface GlobalConfigInfo {
  email?: string;
  organization?: string;
  cachedUsage?: unknown;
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

function objectOrUndefined(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

/** The account data of one `.claude.json` file; `profile` tells whether it had the account's profile. */
function readConfigFile(file: string): { info: GlobalConfigInfo; profile: boolean } {
  const j = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const profile = objectOrUndefined(j.oauthAccount);
  const email = trimmed(profile?.emailAddress);
  const info: GlobalConfigInfo = {
    email,
    organization: meaningfulOrganization(trimmed(profile?.organizationName), email),
    cachedUsage: objectOrUndefined(j.cachedUsageUtilization),
  };
  return { info, profile: !!profile };
}

/**
 * Reads from the Claude Code global config ($HOME/.claude.json for the default account, <dir>/.claude.json
 * for the others) only the account identification and the usage cache. The default account of ANOTHER profile (the `.claude`
 * folder of Claude Code on Windows, seen from WSL) also keeps its copy next to the folder.
 */
export function readGlobalConfig(dir: string): GlobalConfigInfo {
  const candidates =
    basename(dir) === '.claude' ? [join(dirname(dir), '.claude.json'), join(dir, '.claude.json')] : [join(dir, '.claude.json')];
  let fallback: GlobalConfigInfo | undefined;
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const { info, profile } = readConfigFile(file);
      if (profile) return info;
      fallback ??= info;
    } catch {
      // invalid JSON (still being written?): tries the next candidate
    }
  }
  return fallback ?? {};
}
