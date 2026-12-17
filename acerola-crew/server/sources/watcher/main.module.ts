// Main transcript of a Claude Code session: finds it, reads its end and then what it grows by, follows it when Claude Code moves
// it, and merges the beginning that is read in the background.
import { sep } from 'node:path';
import { SPECIAL } from '../../../shared/activity/activity.module';
import { tr } from '../../../shared/i18n.module';
import { log } from '../../log.module';
import type { Office, TranscriptSummary } from '../../model/office.module';
import { ShellTracker } from '../shells.module';
import { sessionDirOf } from '../subagents.module';
import { FileTail } from '../tail.module';
import { createTranscriptState, titleOf, type ShellEvent } from '../transcript.util';
import type { FsWatchers } from './fs-watch.module';
import type { PrefixQueue } from './prefix.module';
import { applyResult, applyShellSignal, applySignal } from './signals.module';
import type { SessionTracker } from './tracker.type';
import { findTranscript, parseWatchedLine, readCustomTitleFile } from './transcript.util';

/** Activities recovered from the start of the main transcript for the long timeline. */
const PREFIX_HISTORY = 120;

/** What the main transcript follower needs from the watcher that owns it. */
export interface MainHost {
  readonly office: Office;
  readonly tailBytes: number;
  readonly fsWatchers: FsWatchers;
  readonly prefixes: PrefixQueue;
  now(): number;
  /** Whether the tracker is still the one of its session (the session may have been closed or switched). */
  isCurrent(tracker: SessionTracker): boolean;
}

/** Reads the main transcripts of the sessions and applies them to the office. */
export class MainTranscript {
  constructor(private readonly host: MainHost) {}

  /** Reads what the main transcript grew by (finding and loading it first, when it is not known yet). */
  pump(tracker: SessionTracker): void {
    if (!tracker.tail) {
      this.open(tracker);
      return;
    }
    for (let i = 0; i < 4; i++) {
      const chunk = tracker.tail.read();
      if (chunk.missing) {
        this.relocate(tracker);
        return;
      }
      if (chunk.reset) {
        log.warn(tr('Transcript da sessão {0} foi truncado/substituído; relendo.', [tracker.key]));
        this.load(tracker, tracker.tail.path);
        return;
      }
      this.applyLines(tracker, chunk.lines, true);
      if (chunk.lines.length) this.applySummary(tracker);
      if (!chunk.more) break;
    }
  }

  /** Sends the title, tasks, stats and metadata of the main transcript to the office. */
  applySummary(tracker: SessionTracker): void {
    const state = tracker.state;
    const summary: TranscriptSummary = {
      tasks: state.tasks,
      stats: { ...state.stats, subagents: state.stats.subagents + tracker.workflowAgents },
    };
    const title = titleOf(state);
    if (title) summary.title = title;
    if (state.model) summary.model = state.model;
    if (state.gitBranch) summary.gitBranch = state.gitBranch;
    if (state.permissionMode) summary.permissionMode = state.permissionMode;
    if (state.reply) summary.reply = state.reply;
    if (state.lastAt !== undefined) summary.lastAt = state.lastAt;
    this.host.office.applyTranscript(tracker.key, summary);
  }

  /**
   * Background shells left open at the start of the file (read after the end window):
   * they enter the tracker, unless the window has already shown their completion.
   */
  mergeOlderShells(tracker: SessionTracker, owner: string, events: readonly ShellEvent[]): void {
    if (!events.length) return;
    const older = new ShellTracker();
    for (const event of events) applyShellSignal(older, owner, event.signal, event.at);
    if (tracker.shells.merge(older.openBackground())) tracker.shells.prune(this.host.now(), tracker.entry.startedAt);
  }

  /** The transcript is not known yet: looks for it (at most every 3 s) and, once found, loads it and starts watching. */
  private open(tracker: SessionTracker): void {
    const path = this.resolve(tracker);
    if (!path) return;
    tracker.transcriptPath = path;
    this.load(tracker, path);
    this.host.fsWatchers.watchSession(tracker);
  }

  private resolve(tracker: SessionTracker): string | undefined {
    const now = this.host.now();
    if (now < tracker.nextResolveAt) return undefined;
    tracker.nextResolveAt = now + 3_000;
    return findTranscript(tracker);
  }

  /**
   * The transcript disappeared from the known path: Claude Code moves it (with the session and subagents folder) when the
   * session changes cwd, such as when entering a worktree. Finds the new one by sessionId and keeps reading from the same point.
   */
  private relocate(tracker: SessionTracker): void {
    const from = tracker.transcriptPath;
    const target = this.resolve(tracker);
    if (!from || !target || !tracker.tail || target === from) return;
    const oldDir = sessionDirOf(from);
    const newDir = sessionDirOf(target);
    const move = (filePath: string) => (filePath.startsWith(oldDir + sep) ? newDir + filePath.slice(oldDir.length) : filePath);
    tracker.tail.relocate(target);
    tracker.transcriptPath = target;
    for (const sub of tracker.subs.values()) {
      sub.file = { ...sub.file, path: move(sub.file.path), metaPath: move(sub.file.metaPath) };
      sub.tail.relocate(sub.file.path);
    }
    tracker.known = new Map([...tracker.known].map(([filePath, size]) => [move(filePath), size]));
    this.host.fsWatchers.closeSession(tracker);
    this.host.fsWatchers.watchSession(tracker);
    log.info(tr('Sessão {0}: transcript mudou de pasta; seguindo em {1}.', [tracker.key, target]));
  }

  /** Reads the end of the transcript (≈1 MB) and schedules the read of the beginning in the background. */
  private load(tracker: SessionTracker, path: string): void {
    const tail = new FileTail(path);
    const start = tail.seekTail(this.host.tailBytes);
    tracker.tail = tail;
    tracker.state = createTranscriptState({ trackPrefix: start > 0 });
    for (let i = 0; i < 64; i++) {
      const chunk = tail.read();
      this.applyLines(tracker, chunk.lines, false);
      if (!chunk.more) break;
    }
    tracker.customTitleFile = readCustomTitleFile(sessionDirOf(path));
    if (tracker.customTitleFile) tracker.state.customTitle ??= tracker.customTitleFile;
    this.applySummary(tracker);
    if (start > 0) this.queuePrefix(tracker, path, start);
  }

  /** Reads the beginning of the main transcript in the background and merges it, if the session is still the same. */
  private queuePrefix(tracker: SessionTracker, path: string, end: number): void {
    const state = tracker.state;
    this.host.prefixes.queue({
      path,
      end,
      state,
      done: (signals, older, shellEvents) => {
        if (!this.host.isCurrent(tracker) || tracker.state !== state) return;
        for (const sig of signals)
          applySignal(this.host.office, tracker, sig, { owner: tracker.key, timestamp: this.host.now(), live: true });
        this.mergeOlderShells(tracker, tracker.key, shellEvents);
        if (tracker.customTitleFile) state.customTitle ??= tracker.customTitleFile;
        this.applySummary(tracker);
        // The end window (≈1 MB) may cover only minutes of a long session: completes the timeline.
        this.host.office.mergeHistory(tracker.key, older);
      },
      opts: { idPrefix: tracker.key, keepActivities: PREFIX_HISTORY },
    });
  }

  /**
   * Applies a batch of main agent lines. Claude Code only writes the AskUserQuestion call together
   * with the answer: if the question arrives in the batch already answered, it becomes "Received your answer"
   * (in the right place in the feed) instead of a late "Asking a question".
   */
  private applyLines(tracker: SessionTracker, lines: string[], live: boolean): void {
    const results = lines.map((line) => parseWatchedLine(tracker.state, line, { idPrefix: tracker.key, now: this.host.now() }));
    for (const result of results) {
      for (const item of result.activities) {
        if (item.activity.kind === 'ask' && item.toolUseId && !tracker.state.pendingTools.has(item.toolUseId)) {
          item.activity = { ...item.activity, ...SPECIAL.answered(item.activity.detail) };
        }
      }
      applyResult({ office: this.host.office, tracker, agentId: tracker.key, live }, result);
    }
  }
}
