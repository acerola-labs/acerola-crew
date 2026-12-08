// fs.watch of the Codex source (source.ts): the locks folder and each thread's rollout only speed up the next read cycle
// (the source's `schedule`). Turned off (tests) or unsupported, polling covers it.
import { watch, type FSWatcher } from 'node:fs';
import type { ThreadTracker } from './source-types.util';

/** Accelerators for the Codex source: fs.watch on the locks folder and the rollout files, which schedule an earlier read. */
export class CodexWatchers {
  constructor(
    private readonly useWatch: boolean,
    private readonly dirWatchers: Map<string, FSWatcher>,
    private readonly schedule: () => void,
  ) {}

  // ---------------------------------------------------------------- fs.watch (accelerator)

  watchDir(dir: string): void {
    if (!this.useWatch || this.dirWatchers.has(dir)) return;
    try {
      const w = watch(dir, { persistent: false }, () => this.schedule());
      w.on('error', () => {
        w.close();
        this.dirWatchers.delete(dir);
      });
      this.dirWatchers.set(dir, w);
    } catch {
      // no support: polling covers it
    }
  }

  watchFile(tracker: ThreadTracker, path: string): void {
    if (!this.useWatch) return;
    this.unwatch(tracker);
    try {
      const w = watch(path, { persistent: false }, () => this.schedule());
      w.on('error', () => w.close());
      tracker.watcher = w;
    } catch {
      // no support: polling covers it
    }
  }

  unwatch(tracker: ThreadTracker): void {
    tracker.watcher?.close();
    delete tracker.watcher;
  }
}
