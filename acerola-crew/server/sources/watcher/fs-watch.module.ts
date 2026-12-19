// fs.watch as an accelerator of the Claude Code watcher: an event brings the next polling cycle forward. It is only a hint (in
// Docker with a macOS bind mount the events may not arrive), so every failure to watch is swallowed: polling covers it.
import { existsSync, watch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import { sessionDirOf } from '../subagents.module';
import type { SessionTracker } from './tracker.type';

/** The fs.watch handles of the watcher: one per registry folder and, per session, its transcript and its subagents folder. */
export class FsWatchers {
  private readonly dirWatchers = new Map<string, FSWatcher>();

  constructor(
    private readonly enabled: boolean,
    private readonly onEvent: () => void,
  ) {}

  /** Watches a registry folder (once). */
  watchDir(dir: string): void {
    if (!this.enabled || this.dirWatchers.has(dir)) return;
    try {
      const w = watch(dir, { persistent: false }, () => this.onEvent());
      w.on('error', () => {
        w.close();
        this.dirWatchers.delete(dir);
      });
      this.dirWatchers.set(dir, w);
    } catch {
      // no support/folder does not exist: polling covers it
    }
  }

  /** Watches the transcript of the session and its subagents folder. */
  watchSession(tracker: SessionTracker): void {
    if (!this.enabled || !tracker.transcriptPath) return;
    this.addWatch(tracker, tracker.transcriptPath, false);
    this.watchSubagents(tracker);
  }

  /** Watches the subagents folder of the session, once it exists. */
  watchSubagents(tracker: SessionTracker): void {
    if (!this.enabled || tracker.watchingSubs || !tracker.transcriptPath) return;
    const subDir = join(sessionDirOf(tracker.transcriptPath), 'subagents');
    if (existsSync(subDir)) tracker.watchingSubs = this.addWatch(tracker, subDir, true);
  }

  /** Stops watching what belongs to the session. */
  closeSession(tracker: SessionTracker): void {
    for (const w of tracker.watchers) w.close();
    tracker.watchers = [];
    tracker.watchingSubs = false;
  }

  /** Stops watching the registry folders. */
  closeDirs(): void {
    for (const w of this.dirWatchers.values()) w.close();
    this.dirWatchers.clear();
  }

  private addWatch(tracker: SessionTracker, path: string, recursive: boolean): boolean {
    try {
      const w = watch(path, { persistent: false, recursive }, () => this.onEvent());
      w.on('error', () => w.close());
      tracker.watchers.push(w);
      return true;
    } catch {
      return false; // no support: polling covers it
    }
  }
}
