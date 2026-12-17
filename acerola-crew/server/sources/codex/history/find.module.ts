// Finding the rollout of a thread inside the folder of an account.
import { readdirSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { compareRollouts, parseRolloutName, rolloutDirs } from '../files.module';

/** A rollout file found for a thread. */
interface FoundRollout {
  path: string;
  mtimeMs: number;
}

/** The names in a folder; [] when it cannot be listed. */
function namesIn(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** The file with its links resolved, only when it is a regular file inside `root` (a link pointing outside is not valid). */
function rolloutFile(dir: string, name: string, root: string): FoundRollout | undefined {
  try {
    const real = realpathSync(join(dir, name));
    if (!real.startsWith(root + sep)) return undefined;
    const stats = statSync(real);
    return stats.isFile() ? { path: real, mtimeMs: stats.mtimeMs } : undefined;
  } catch {
    return undefined; // vanished between the listing and the read
  }
}

/**
 * The rollout of the thread `id` (lowercase) in the account folder `accountDir` whose real path is `root`. Reverted thread (more
 * than one rollout): the one with the most recent last line counts; the mtime only breaks ties. `compressed` = there is a
 * rollout that is only compressed (.jsonl.zst), which cannot be read yet.
 */
export function findRollout(accountDir: string, root: string, id: string): { best?: FoundRollout; compressed: boolean } {
  let best: FoundRollout | undefined;
  let compressed = false;
  for (const dir of rolloutDirs(accountDir)) {
    for (const name of namesIn(dir)) {
      const parsed = parseRolloutName(name);
      if (!parsed || parsed.threadId !== id) continue;
      if (parsed.compressed) {
        compressed = true;
        continue;
      }
      const found = rolloutFile(dir, name, root);
      if (found && (!best || compareRollouts(found, best) > 0)) best = found;
    }
  }
  return { best, compressed };
}
