// Subagent following of the Claude Code watcher: finds the transcripts in <session>/subagents/ (including those of workflows),
// puts each subagent in the office, reads what they write and concludes them when they are done.
import { tr } from '../../../shared/i18n.module';
import { errMsg, log } from '../../log.module';
import type { Office } from '../../model/office.module';
import {
  BOOT_RECENT_MS,
  concludedByIdle,
  isTeammate,
  listSubagentFiles,
  PENDING_TOOL_TIMEOUT_MS,
  readSubagentMeta,
  sessionDirOf,
  type SubagentFile,
  type SubagentMeta,
} from '../subagents.module';
import { FileTail } from '../tail.module';
import { createTranscriptState, type LineResult, type ShellEvent, type TranscriptState } from '../transcript.util';
import { isSubFinished, journalOf } from './finished.module';
import { reactivateIfResumed, settle } from './follower/pump.module';
import { addToOffice } from './follower/register.module';
import { statOf, subSummaryOf, teammateFromOlderProcess } from './follower/summary.util';
import type { OpenMode, ScanCycle, SubStart } from './follower/types.type';
import { applyResult } from './signals.module';
import type { PrefixRequest } from './prefix.type';
import type { SessionTracker, SubTracker } from './tracker.type';
import { addBounded, parseWatchedLine, pendingToolAtEnd } from './transcript.util';

/** What the follower needs from the watcher that owns it. */
export interface FollowerHost {
  readonly office: Office;
  readonly tailBytes: number;
  now(): number;
  applyMainSummary(tracker: SessionTracker): void;
  queuePrefix(request: PrefixRequest): void;
  mergeOlderShells(tracker: SessionTracker, owner: string, events: readonly ShellEvent[]): void;
  watchSubagents(tracker: SessionTracker): void;
}

/** Finds, opens, reads and concludes the subagents of the sessions. */
export class SubagentFollower {
  constructor(private readonly host: FollowerHost) {}

  /** Looks for new subagent files of the session (and for old ones written again). */
  scan(tracker: SessionTracker, boot: boolean): void {
    if (!tracker.transcriptPath) return;
    const now = this.host.now();
    const busy = (tracker.entry.status !== 'idle' && tracker.entry.status !== 'shell') || tracker.subs.size > 0;
    if (!boot && !busy && now - tracker.lastSubScanAt < 5_000) return;
    tracker.lastSubScanAt = now;
    this.host.watchSubagents(tracker);
    const files = listSubagentFiles(sessionDirOf(tracker.transcriptPath));
    this.updateWorkflowAgents(tracker, files);
    // First scan of the session (boot or resumed session): only those written recently get in —
    // or those still in the middle of a tool (e.g. a long command, without writing anything for minutes).
    const cycle: ScanCycle = { now, firstScan: !tracker.scanned };
    for (const file of files) this.scanFile(tracker, file, cycle);
    tracker.scanned = true;
  }

  /** Reads what the subagents wrote, and concludes, resumes or idles them. */
  pump(tracker: SessionTracker): void {
    const now = this.host.now();
    for (const sub of [...tracker.subs.values()]) {
      if (!this.host.office.has(sub.id)) {
        // Already left the office (grace period over).
        tracker.subs.delete(sub.agentId);
        tracker.known.set(sub.file.path, sub.tail.size);
        continue;
      }
      // Re-read every cycle: "finished" enters when the subagent stops and leaves when it is resumed.
      sub.meta = readSubagentMeta(sub.file.metaPath) ?? sub.meta;
      const fresh = this.readFresh(tracker, sub, now);
      if (this.host.office.isSubDone(sub.id)) reactivateIfResumed(this.host.office, { tracker, sub, fresh, now });
      else settle(this.host.office, { tracker, sub, fresh, now });
    }
  }

  /** Counts the workflow subagents (they add to the stats of the main agent). */
  private updateWorkflowAgents(tracker: SessionTracker, files: SubagentFile[]): void {
    const workflowAgents = files.filter((agentFile) => agentFile.runId).length;
    if (workflowAgents === tracker.workflowAgents) return;
    tracker.workflowAgents = workflowAgents;
    this.host.applyMainSummary(tracker);
  }

  /** One file of the subagents folder: opens it when it is new or was written again after leaving. */
  private scanFile(tracker: SessionTracker, file: SubagentFile, cycle: ScanCycle): void {
    if (tracker.subs.has(file.agentId)) return;
    const stat = statOf(file.path);
    if (!stat) return;
    const known = tracker.known.get(file.path);
    if (known === undefined) this.scanNewFile(tracker, file, stat, cycle);
    else if (stat.size > known) {
      // Written again after leaving: resumed by SendMessage (the toolUseId is still the one of the concluded spawn).
      addBounded(tracker.resumed, file.agentId);
      this.open(tracker, file, 'regrown');
    }
  }

  /** A file not seen before: opens it, unless it is stale on the first scan and not still running. */
  private scanNewFile(tracker: SessionTracker, file: SubagentFile, stat: { size: number; mtimeMs: number }, cycle: ScanCycle): void {
    const stale = cycle.firstScan && cycle.now - stat.mtimeMs > BOOT_RECENT_MS;
    // The meta is read once and passed on to open. An idle team member stays alive (open decides:
    // one from a previous process stays out); its check is cheap and comes before reading the end of the transcript.
    const meta = stale ? readSubagentMeta(file.metaPath) : undefined;
    if (stale && !isTeammate(meta) && !this.maybeStillRunning(tracker, file, cycle.now - stat.mtimeMs)) {
      tracker.known.set(file.path, stat.size);
      return;
    }
    this.open(tracker, file, cycle.firstScan ? 'replay' : 'new', meta);
  }

  /**
   * Subagent quiet for more than BOOT_RECENT_MS on the first scan, but that may be working:
   * its last message called a tool that has not answered yet (long command) or the workflow
   * journal says it started and did not finish. The final decision stays with open (isSubFinished and
   * concludedByIdle, which waits up to PENDING_TOOL_TIMEOUT_MS with a pending tool).
   */
  private maybeStillRunning(tracker: SessionTracker, file: SubagentFile, quietMs: number): boolean {
    if (quietMs >= PENDING_TOOL_TIMEOUT_MS) return false;
    if (file.runId && !tracker.finishedRuns.has(file.runId)) {
      const j = journalOf(tracker, file.runId).get(file.agentId);
      if (j && !j.done) return true;
    }
    return pendingToolAtEnd(file.path);
  }

  /** Puts a subagent in the office; a file that cannot be opened is ignored until its size changes again. */
  private open(tracker: SessionTracker, file: SubagentFile, mode: OpenMode, meta?: SubagentMeta): void {
    try {
      this.openUnsafe(tracker, file, mode, meta);
    } catch (err) {
      // Problematic file: ignore until its size changes again.
      tracker.known.set(file.path, statOf(file.path)?.size ?? 0);
      log.warnOnce(`sub-open:${file.path}`, tr('Subagente {0} ignorado: {1}', [file.agentId, errMsg(err)]));
    }
  }

  /** Reads the end of the subagent transcript (all of it if it is small) and parses its lines. */
  private readStart(tracker: SessionTracker, file: SubagentFile, now: number): SubStart {
    const tail = new FileTail(file.path);
    // New and small file: seekTail returns 0 and reads everything; large: only the end.
    const start = tail.seekTail(this.host.tailBytes);
    const state = createTranscriptState({ trackPrefix: start > 0 });
    const id = `${tracker.sessionId}:${file.agentId}`;
    const results: LineResult[] = [];
    for (let i = 0; i < 64; i++) {
      const chunk = tail.read();
      for (const line of chunk.lines) results.push(parseWatchedLine(state, line, { idPrefix: id, now }));
      if (!chunk.more) break;
    }
    return { tail, state, start, id, results };
  }

  /** Whether a subagent that is being opened has already finished, and whether it is quiet. */
  private judge(
    tracker: SessionTracker,
    file: SubagentFile,
    meta: SubagentMeta | undefined,
    input: { mode: OpenMode; begin: SubStart; now: number },
  ) {
    const { mode, begin, now } = input;
    const { tail, state } = begin;
    const teammate = isTeammate(meta);
    const quiet =
      mode !== 'new' && concludedByIdle({ now, lastWriteAt: tail.mtimeMs, ended: state.ended, pendingTool: state.pendingTools.size > 0 });
    // A quiet team member is idle, not concluded; it only dies with the shutdown or with the process.
    const finished =
      isSubFinished(tracker, file, meta) ||
      (teammate && state.shutdown === true) ||
      (teammate ? teammateFromOlderProcess(tracker, tail.mtimeMs, mode === 'replay' && quiet) : quiet);
    return { teammate, quiet, finished };
  }

  private openUnsafe(tracker: SessionTracker, file: SubagentFile, mode: OpenMode, knownMeta?: SubagentMeta): void {
    const now = this.host.now();
    const meta = knownMeta ?? readSubagentMeta(file.metaPath);
    const begin = this.readStart(tracker, file, now);
    const { teammate, quiet, finished } = this.judge(tracker, file, meta, { mode, begin, now });
    if (finished) {
      tracker.resumed.delete(file.agentId);
      tracker.known.set(file.path, begin.tail.size);
      return;
    }
    const sub = addToOffice(this.host.office, { tracker, file, meta, begin, idle: teammate && quiet, now });
    if (!sub) return;
    tracker.known.delete(file.path);
    tracker.subs.set(file.agentId, sub);
    for (const result of begin.results) applyResult({ office: this.host.office, tracker, agentId: begin.id, live: mode === 'new' }, result);
    this.applySummary(sub);
    if (begin.start > 0) this.queueSubPrefix(tracker, sub, begin);
  }

  /** Reads the beginning of a large subagent transcript in the background. */
  private queueSubPrefix(tracker: SessionTracker, sub: SubTracker, begin: SubStart): void {
    this.host.queuePrefix({
      path: sub.file.path,
      end: begin.start,
      state: begin.state,
      done: (_signals, _older, shellEvents) => {
        if (tracker.subs.get(sub.agentId) !== sub) return;
        this.applySummary(sub);
        this.host.mergeOlderShells(tracker, sub.id, shellEvents);
      },
    });
  }

  private applySummary(sub: SubTracker): void {
    this.host.office.applyTranscript(sub.id, subSummaryOf(sub));
  }

  /** Reads up to four chunks of new lines of the subagent; returns how many activities they brought. */
  private readFresh(tracker: SessionTracker, sub: SubTracker, now: number): number {
    let fresh = 0;
    for (let i = 0; i < 4; i++) {
      let chunk;
      try {
        chunk = sub.tail.read();
      } catch (err) {
        log.warnOnce(`sub:${sub.id}`, tr('Subagente {0}: {1}', [sub.id, errMsg(err)]));
        break;
      }
      for (const line of chunk.lines) {
        const res = parseWatchedLine(sub.state, line, { idPrefix: sub.id, now });
        fresh += res.activities.length;
        applyResult({ office: this.host.office, tracker, agentId: sub.id, live: true }, res);
      }
      if (chunk.lines.length) this.applySummary(sub);
      if (!chunk.more) break;
    }
    return fresh;
  }
}
