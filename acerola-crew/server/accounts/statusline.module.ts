// 'statusline' usage source: files <usageDir>/<account>.json written by the Crew mod from the JSON that Claude Code itself
// sends to the statusline command (rate_limits field), or by the Claude Code mod (mod/crew, from `$.session.usage()`), in the
// same format. Reads no credentials and calls no API: only small files, re-read every ~5 s.
//
// Format (the tap writes ONLY this; the mod adds "source": "mod", which becomes AccountUsage.via):
//   {"accountId": ".claude-conta2", "configDir": "/Users/x/.claude-conta2", "fetchedAt": 1790000000000,
//    "five_hour": {"utilization": 42, "resets_at": 1790003600}, "seven_day": {"utilization": 15, "resets_at": 1790500000}}
// `resets_at` comes in seconds (as Claude Code sends it); `fetchedAt` in ms.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountUsage } from '../../shared/types.type';
import { toEpochMs, usageFromWindows } from './usage.module';

/** Files larger than this are not from the tap (the tap writes ~250 bytes): ignored. */
const MAX_FILE_BYTES = 64 * 1024;

/** A usage reading taken from one statusline file. */
export interface StatuslineUsage {
  /** Source file (for diagnosis). */
  file: string;
  accountId?: string;
  configDir?: string;
  usage: AccountUsage;
}

/** The trimmed text of a value, or undefined when it is not a non-blank string. */
function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** The JSON object inside the text, or undefined when it is not valid JSON or not an object. */
function parseJsonObject(raw: string): Record<string, unknown> | undefined {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return undefined;
  return json as Record<string, unknown>;
}

/** When the reading was taken: `fetchedAt`, else the file's modification time. */
function fetchedAtOf(record: Record<string, unknown>, mtimeMs?: number): number | undefined {
  return toEpochMs(record.fetchedAt) ?? (mtimeMs !== undefined ? Math.round(mtimeMs) : undefined);
}

/**
 * Interprets the content of a file from the tap. `mtimeMs` is used when `fetchedAt` is missing; dates in the future
 * (different clocks) are capped at `now`.
 */
export function parseStatuslineFile(raw: string, file: string, now: number, mtimeMs?: number): StatuslineUsage | undefined {
  const record = parseJsonObject(raw);
  if (!record) return undefined;
  const fetched = fetchedAtOf(record, mtimeMs);
  if (fetched === undefined) return undefined;
  const usage = usageFromWindows({ five_hour: record.five_hour, seven_day: record.seven_day }, 'statusline', Math.min(now, fetched));
  if (!usage) return undefined;
  usage.via = record.source === 'mod' ? 'mod' : 'tap';
  const out: StatuslineUsage = { file, usage };
  const accountId = str(record.accountId);
  const configDir = str(record.configDir);
  if (accountId) out.accountId = accountId;
  if (configDir) out.configDir = configDir;
  return out;
}

/** The size and modification time of a regular file, or undefined when it is not one or is gone. */
function statRegularFile(path: string): { size: number; mtimeMs: number } | undefined {
  try {
    const stat = statSync(path);
    return stat.isFile() ? { size: stat.size, mtimeMs: stat.mtimeMs } : undefined;
  } catch {
    return undefined;
  }
}

/** The file's text parsed as a statusline reading; undefined when it is gone between the stat and the read. */
function readStatuslineFile(path: string, now: number, mtimeMs: number): StatuslineUsage | undefined {
  try {
    return parseStatuslineFile(readFileSync(path, 'utf8'), path, now, mtimeMs);
  } catch {
    return undefined;
  }
}

/** One entry of the per-file cache: the signature of the file and what was parsed from it. */
interface CachedReading {
  size: number;
  mtimeMs: number;
  parsed?: StatuslineUsage;
}

/** Reads <dir>/*.json with a cache per file (only re-interprets what changed in size or date). */
export class StatuslineUsageReader {
  private cache = new Map<string, CachedReading>();

  constructor(readonly dir: string) {}

  read(now: number): StatuslineUsage[] {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      // Folder does not exist yet (tap not installed or no session since the installation).
      this.cache.clear();
      return [];
    }
    const seen = new Set<string>();
    const out: StatuslineUsage[] = [];
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const path = join(this.dir, name);
      const stat = statRegularFile(path);
      if (!stat) continue;
      seen.add(path);
      const reading = this.readingOf(path, stat, now);
      if (reading) out.push(reading);
    }
    for (const path of [...this.cache.keys()]) if (!seen.has(path)) this.cache.delete(path);
    return out;
  }

  /** The reading of one file: from the cache while it is unchanged, else parsed again (keeping the last good one if it fails). */
  private readingOf(path: string, { size, mtimeMs }: { size: number; mtimeMs: number }, now: number): StatuslineUsage | undefined {
    const cached = this.cache.get(path);
    if (cached && cached.size === size && cached.mtimeMs === mtimeMs) return cached.parsed;
    if (size > MAX_FILE_BYTES) {
      this.cache.set(path, { size, mtimeMs }); // too large: not from the tap nor from the mod
      return undefined;
    }
    const parsed = readStatuslineFile(path, now, mtimeMs); // undefined: gone between the stat and the read
    if (parsed) {
      this.cache.set(path, { size, mtimeMs, parsed });
      return parsed;
    }
    // Empty, half a JSON or unreadable: the mod writes with $.fs.write, which is NOT atomic (the tap uses tmp + rename),
    // so the file can be caught in the middle of a write. The last good record of this file counts, and the new signature
    // does not go into the cache: the file is re-read in the next cycle (it is a few bytes).
    return cached?.parsed;
  }
}
