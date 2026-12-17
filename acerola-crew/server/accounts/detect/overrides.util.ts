// Account overrides from CREW_ACCOUNTS (the host passes the ready metadata to the container).
import type { Provider } from '../../../shared/types.type';
import { expandHome } from './dirs.util';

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
export function claudeOverrides(raw: string | undefined): AccountOverride[] {
  return parseAccountOverrides(raw).filter((entry) => entry.provider === undefined || entry.provider === 'claude');
}

/** The override of an account: by id, then by mount folder, then by config folder. */
export function matchOverride(
  overrides: AccountOverride[],
  account: { id: string; dir: string },
  home: string,
): AccountOverride | undefined {
  const { id, dir } = account;
  const norm = (value: unknown) => (typeof value === 'string' && value.trim() ? expandHome(value, home) : undefined);
  return (
    overrides.find((entry) => entry.id === id) ??
    overrides.find((entry) => norm(entry.mountDir) === dir) ??
    overrides.find((entry) => norm(entry.configDir) === dir)
  );
}
