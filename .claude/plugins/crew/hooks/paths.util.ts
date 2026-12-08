// Pure path and environment helpers of the Crew mod. The mod environment has no node:path, so paths are handled as text.
import { DEFAULT_PORT } from './crew.config.ts';

/** Start of a Windows path: a drive letter (`C:`) or the double backslash of a UNC path. */
const WINDOWS_PATH = /^(?:[A-Za-z]:|\\\\)/;
/** A drive letter at the start of a path that already uses `/`. */
const DRIVE_PREFIX = /^[A-Za-z]:(?=\/|$)/;
/** A leading `~` that stands for the home folder. */
const HOME_PREFIX = /^~(?=[\\/]|$)/;
/** Highest valid TCP port plus one. */
const PORT_LIMIT = 65_536;

/** The root of a slashed path: the drive, or one of the two slashes of a UNC path (`//nas/share` needs both). */
function rootOf(slashed: string, isWindows: boolean): string {
  const drive = DRIVE_PREFIX.exec(slashed)?.[0];
  if (drive) return drive;
  return isWindows && slashed.startsWith('//') ? '/' : '';
}

/** Applies a `..` segment to the segments gathered so far. */
function applyParent(segments: string[], absolute: boolean): void {
  if (segments.length && segments[segments.length - 1] !== '..') segments.pop();
  else if (!absolute) segments.push('..');
}

/** The segments of a path with empty ones, `.` and resolvable `..` removed. */
function collapseSegments(path: string, absolute: boolean): string[] {
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') applyParent(segments, absolute);
    else segments.push(segment);
  }
  return segments;
}

/**
 * Normalizes a path (repeated slashes, `.`, `..` and the trailing slash): the mod environment has no node:path.
 * Windows paths (with a drive or UNC) come out with `/`, which Windows also accepts, and the drive letter (`C:`) counts
 * as the root: that way the server in Docker, which is Linux, still finds the account folder name in the stored configDir.
 * In the others, `\` is part of the name (Linux and macOS) and stays as it is.
 */
export function normalizePath(path: string): string {
  const isWindows = WINDOWS_PATH.test(path);
  const slashed = isWindows ? path.replace(/\\/g, '/') : path;
  const root = rootOf(slashed, isWindows);
  const rest = slashed.slice(root.length);
  const absolute = rest.startsWith('/');
  const joined = collapseSegments(rest, absolute).join('/');
  if (absolute) return `${root}/${joined}`;
  return root + (joined || (root ? '' : '.'));
}

/** A leading `~` becomes the home folder (as the tap does with CLAUDE_CONFIG_DIR and CREW_USAGE_DIR). */
function expandHome(path: string, home: string | undefined): string {
  return home && HOME_PREFIX.test(path) ? home + path.slice(1) : path;
}

/** Account config dir: the first item of CLAUDE_CONFIG_DIR (with `~` expanded) or ~/.claude. */
export function configDirOf(claudeConfigDir: string | undefined, home: string | undefined): string | undefined {
  const first = (claudeConfigDir ?? '').split(',')[0]?.trim() ?? '';
  if (first) return normalizePath(expandHome(first, home));
  return home ? normalizePath(`${home}/.claude`) : undefined;
}

/** Account id = the folder name (the server's AccountInfo.id, e.g. ".claude-conta2"). */
export function accountIdOf(configDir: string): string | undefined {
  const name = configDir.split('/').filter(Boolean).pop();
  return name && name !== '.' && name !== '..' ? name : undefined;
}

/** Folder of the captured usage: CREW_USAGE_DIR (with `~` expanded) or ~/.crew/usage; undefined without either. */
export function usageDirOf(crewUsageDir: string | undefined, home: string | undefined): string | undefined {
  const explicit = (crewUsageDir ?? '').trim();
  if (explicit) return normalizePath(expandHome(explicit, home));
  return home ? normalizePath(`${home}/.crew/usage`) : undefined;
}

/** The Crew port from CREW_PORT, or the default when it is missing or not a valid port. */
export function portOf(raw: string | undefined): number {
  const port = Number.parseInt(raw ?? '', 10);
  return Number.isInteger(port) && port > 0 && port < PORT_LIMIT ? port : DEFAULT_PORT;
}
