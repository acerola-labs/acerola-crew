// Thread names: session_index.jsonl, where Codex only appends lines (the last one for each id wins), read from the end.
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { maskSecrets, truncate } from '../../../../shared/activity/activity.module';
import { tr } from '../../../../shared/i18n.module';
import { errMsg, log } from '../../../log.module';
import { isThreadId } from '../rollout/rollout.util';
import { withFile } from './rollout.module';

/** File with the names of the threads, inside the Codex folder. */
export const SESSION_INDEX = 'session_index.jsonl';
const INDEX_MAX = 4 * 1024 * 1024;
const TITLE_MAX = 90;

/** No thread has a name. */
export const NO_NAMES: ReadonlyMap<string, string> = new Map();

/** {id, thread_name} of a session_index.jsonl line (id in lowercase); undefined = invalid line. */
function indexEntry(line: string): { id: string; name: string } | undefined {
  if (!line.trim()) return undefined;
  try {
    const j = JSON.parse(line) as { id?: unknown; thread_name?: unknown } | null;
    return j && isThreadId(j.id) && typeof j.thread_name === 'string' ? { id: j.id.toLowerCase(), name: j.thread_name } : undefined;
  } catch {
    return undefined; // cut line or invalid JSON
  }
}

/** {id -> name} from the text of session_index.jsonl; `cut` = it starts in the middle of a line (read from the end). */
function namesFrom(text: string, cut: boolean): ReadonlyMap<string, string> {
  const lines = text.split('\n');
  if (cut) lines.shift();
  const names = new Map<string, string>();
  for (const line of lines) {
    const entry = indexEntry(line);
    if (!entry) continue;
    // Masked before cutting (a secret cut in the middle would escape the pattern).
    const name = truncate(maskSecrets(entry.name), TITLE_MAX);
    if (name) names.set(entry.id, name);
    else names.delete(entry.id);
  }
  return names;
}

/** {id -> name} from session_index.jsonl: the last line of each id wins; an empty name = no name. */
export async function readThreadNames(path: string, size: number): Promise<ReadonlyMap<string, string>> {
  const start = Math.max(0, size - INDEX_MAX);
  return namesFrom(await withFile(path, size, async (read) => (await read(start, size - start)).toString('utf8')), start > 0);
}

/** Same as readThreadNames, but synchronous (the poll of the live source is synchronous). */
function readThreadNamesSync(path: string, size: number): ReadonlyMap<string, string> {
  const start = Math.max(0, size - INDEX_MAX);
  const descriptor = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(size - start);
    const bytesRead = buf.length > 0 ? readSync(descriptor, buf, 0, buf.length, start) : 0;
    return namesFrom(buf.subarray(0, bytesRead).toString('utf8'), start > 0);
  } finally {
    closeSync(descriptor);
  }
}

/**
 * Thread names for the live agents: the same session_index.jsonl (and the same rules) as the history's title, re-read only when
 * the size changes. A read error does not stay in the cache: the next call tries again.
 */
export class ThreadNameIndex {
  private readonly cache = new Map<string, { size: number; names: ReadonlyMap<string, string> }>();

  /** Name of the thread in the account whose folder is `home` (already masked and cut); undefined = no name (the 1st instruction counts). */
  nameOf(home: string, threadId: string): string | undefined {
    return this.names(home).get(threadId.toLowerCase());
  }

  private names(home: string): ReadonlyMap<string, string> {
    const path = join(home, SESSION_INDEX);
    let size: number;
    try {
      const stats = statSync(path);
      if (!stats.isFile()) return NO_NAMES;
      size = stats.size;
    } catch {
      return NO_NAMES; // no index (TUI without /rename, exec)
    }
    const hit = this.cache.get(home);
    if (hit?.size === size) return hit.names;
    try {
      const names = readThreadNamesSync(path, size);
      this.cache.set(home, { size, names });
      return names;
    } catch (err) {
      log.warnOnce(
        `codex-index-live:${errMsg(err)}`,
        tr('Codex: session_index.jsonl ilegível ({0}); o título fica na primeira instrução.', [errMsg(err)]),
      );
      return NO_NAMES;
    }
  }
}
