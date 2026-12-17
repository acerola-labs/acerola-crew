// Claude Code agent source (AgentSource 'claude', see sources/source.ts).
// Watches the OPEN Claude Code sessions in all accounts and feeds the Office:
// session registry (status), session transcript (activities, tasks, numbers) and
// subagents (files in <session>/subagents/, including those of workflows).
//
// Performance: the ~1 s polling only touches the session registries, the transcripts of the open
// sessions and the subagents/ folders of those sessions (never the archive of old transcripts).
// fs.watch is only an accelerator (in Docker with a macOS bind mount the events may not arrive).
import { existsSync, readdirSync, readFileSync, statSync, watch, type FSWatcher } from 'node:fs';
import { join, sep } from 'node:path';
import { SPECIAL } from '../../shared/activity/activity.module';
import type { Activity, AgentStatus, SourceInfo } from '../../shared/types.type';
import type { AccountsService } from '../accounts/service.module';
import { errMsg, log } from '../log.module';
import type { Office, TranscriptSummary } from '../model/office.module';
import {
  compareVersions,
  isForeignWindowsEntry,
  registryStatus,
  RegistryReader,
  SHELL_STATUS_VERSION,
  type RegistryEntry,
} from './registry.module';
import {
  reportShellDone,
  SHELL_FALLBACK_MAX_AGE_MS,
  SHELL_MAX_AGE_MS,
  shellsByOwner,
  ShellTracker,
  toShellJob,
  type ShellFinish,
} from './shells.module';
import type { AgentSource } from './source.module';
import {
  BOOT_RECENT_MS,
  concludedByIdle,
  isTeammate,
  PENDING_TOOL_TIMEOUT_MS,
  listSubagentFiles,
  parseJournal,
  readSubagentMeta,
  sessionDirOf,
  subagentRole,
  subagentTypeOf,
  type JournalAgent,
  type SubagentFile,
  type SubagentMeta,
} from './subagents.module';
import { FileTail } from './tail.module';
import {
  createTranscriptState,
  mergePrefix,
  parseLine,
  scanPrefix,
  titleOf,
  type LineResult,
  type ParseContext,
  type ShellEvent,
  type SpawnInfo,
  type TranscriptSignal,
  type TranscriptState,
} from './transcript.util';
import { tr } from '../../shared/i18n.module';
import { windowsPathToWsl } from '../wsl.module';

/** Options for the Claude Code watcher: accounts, office, polling interval and test hooks. */
export interface WatcherOptions {
  accounts: AccountsService;
  office: Office;
  inDocker: boolean;
  now?: () => number;
  pollMs?: number;
  /** How much of the end of each transcript is read when the session is opened (default 1 MB). */
  tailBytes?: number;
  isAlive?: (pid: number) => boolean;
  /** PID alive on Windows (Windows Claude Code sessions seen from WSL; tests). */
  isWindowsAlive?: (pid: number) => boolean;
  /** Platform of this machine. The WSL tests pass 'linux' even when the runner is Windows. */
  platform?: NodeJS.Platform;
  /** Turns off fs.watch (tests). */
  watch?: boolean;
}

/**
 * Session folder as this machine sees it: that of a Windows Claude Code session (`C:\...`) becomes the path
 * mounted in WSL. The transcript stays in the projects/ folder of the original cwd (encodeCwd).
 */
function officeCwd(entry: RegistryEntry, platform: NodeJS.Platform): string {
  return isForeignWindowsEntry(entry, platform) ? windowsPathToWsl(entry.cwd) : entry.cwd;
}

/** cwd -> folder name in projects/ (every non-alphanumeric character becomes "-"). */
export function encodeCwd(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

/** No status in the registry (old versions): infers it from the transcript. */
function statusFromTranscript(state: TranscriptState, now: number): AgentStatus {
  if (state.ended) return 'idle';
  return state.lastAt !== undefined && now - state.lastAt < 90_000 ? 'working' : 'idle';
}

/** Applies a signal to the shell tracker; returns the end of a job, when there is one. */
function applyShellSignal(shells: ShellTracker, owner: string, sig: TranscriptSignal, timestamp: number): ShellFinish | undefined {
  switch (sig.type) {
    case 'shellStart':
      shells.start(owner, sig.shell);
      return undefined;
    case 'shellResult':
      shells.result(sig.toolUseId, { taskId: sig.taskId, error: sig.error, at: timestamp });
      return undefined;
    case 'turnEnd':
      shells.endForeground(owner, timestamp);
      return undefined;
    case 'notification':
      return shells.notify({ toolUseId: sig.toolUseId, taskId: sig.taskId, status: sig.status, summary: sig.summary, at: timestamp });
    case 'stopped':
      return shells.stop(sig.taskId, timestamp);
    default:
      return undefined;
  }
}

interface SubTracker {
  agentId: string;
  id: string;
  file: SubagentFile;
  meta?: SubagentMeta;
  tail: FileTail;
  state: TranscriptState;
}

interface SessionTracker {
  key: string;
  accountId: string;
  dir: string;
  entry: RegistryEntry;
  sessionId: string;
  transcriptPath?: string;
  nextResolveAt: number;
  tail?: FileTail;
  state: TranscriptState;
  customTitleFile?: string;
  subs: Map<string, SubTracker>;
  /** Subagent files already seen and outside the office: known size. */
  known: Map<string, number>;
  spawns: Map<string, SpawnInfo & { owner: string }>;
  launched: Map<string, { agentId?: string; runId?: string }>;
  taskToTool: Map<string, string>;
  runToTool: Map<string, string>;
  finishedTools: Set<string>;
  finishedAgents: Set<string>;
  finishedRuns: Set<string>;
  /** Subagents resumed (SendMessage) after being concluded: earlier completion signals do not count. */
  resumed: Set<string>;
  journals: Map<string, { size: number; agents: Map<string, JournalAgent> }>;
  /** Shells (Bash/Monitor) that the main agent and this session's subagents are waiting on. */
  shells: ShellTracker;
  workflowAgents: number;
  lastSubScanAt: number;
  /** The subagents folder has already been scanned at least once. */
  scanned: boolean;
  watchers: FSWatcher[];
  /** fs.watch of the subagents/ folder already installed (it may appear after the transcript). */
  watchingSubs: boolean;
  /** When the session stopped appearing in the registry. */
  missingSince?: number;
  /** Since when the registry (of a version that writes "shell") says "idle". */
  idleSince?: number;
}

const MAX_SET = 2_000;
/** Text of the "Received a background result" activity (delivery of a <task-notification>). */
const BACKGROUND_RESULT_TEXT = SPECIAL.backgroundResult().text;
/** Activities recovered from the start of the main transcript for the long timeline. */
const PREFIX_HISTORY = 120;
/** Time a session must stay out of the registry to be considered closed. */
const CLOSE_AFTER_MISSING_MS = 1_500;
/**
 * Registry "idle" (of a version that writes "shell") for this long = no background shell running;
 * the margin covers the completion notification still on its way to the transcript.
 */
const IDLE_CLEARS_SHELLS_MS = 30_000;

function addBounded(set: Set<string>, value: string): void {
  set.add(value);
  if (set.size > MAX_SET) set.delete(set.values().next().value as string);
}

/** A line that fails does not discard the others already consumed by the tail. */
function parseWatchedLine(state: TranscriptState, line: string, ctx: ParseContext): LineResult {
  try {
    return parseLine(state, line, ctx);
  } catch (err) {
    log.warnOnce(`line:${ctx.idPrefix}:${errMsg(err)}`, tr('Linha do transcript de {0} ignorada: {1}', [ctx.idPrefix, errMsg(err)]));
    return { activities: [], signals: [], changed: false, at: ctx.now };
  }
}

/** Agent source that follows open Claude Code sessions and their subagents and feeds the Office. */
export class ClaudeWatcher implements AgentSource {
  readonly provider = 'claude' as const;
  private readers = new Map<string, RegistryReader>();
  private sessions = new Map<string, SessionTracker>();
  private sourceInfo = new Map<string, SourceInfo>();
  private dirWatchers = new Map<string, FSWatcher>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private kick: ReturnType<typeof setTimeout> | null = null;
  private lastPollAt = 0;
  private prefixChain: Promise<void> = Promise.resolve();
  private readonly now: () => number;
  private readonly tailBytes: number;
  private readonly useWatch: boolean;
  private stopped = false;
  /** Lowest Claude Code version seen writing "shell" in the registry (starts at the known one). */
  private shellStatusVersion = SHELL_STATUS_VERSION;

  constructor(private readonly opts: WatcherOptions) {
    this.now = opts.now ?? Date.now;
    this.tailBytes = opts.tailBytes ?? 1024 * 1024;
    this.useWatch = opts.watch ?? true;
  }

  /** Boot + periodic polling. */
  start(): void {
    this.boot();
    this.timer = setInterval(() => this.safePoll(), this.opts.pollMs ?? 1_000);
    this.timer.unref?.();
  }

  /** Rebuilds the open sessions without raising notices (the feed comes out in chronological order). Synchronous. */
  boot(): void {
    this.opts.office.beginBoot();
    try {
      this.poll(true);
    } finally {
      this.opts.office.endBoot();
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.kick) clearTimeout(this.kick);
    this.timer = null;
    this.kick = null;
    for (const w of this.dirWatchers.values()) w.close();
    this.dirWatchers.clear();
    for (const tracker of this.sessions.values()) this.closeWatchers(tracker);
  }

  sources(): SourceInfo[] {
    return this.opts.accounts
      .entries()
      .map((account) => this.sourceInfo.get(account.dir) ?? { label: account.id, path: account.detected.configDir, sessions: 0, ok: true });
  }

  /**
   * Path of the transcript of a present agent (terminal): main = "<account>:<pid>"
   * (after /clear or /resume, the new transcript); subagent = "<sessionId>:<agentId>". Undefined if the
   * agent is not tracked (or the main transcript has not been found yet).
   */
  transcriptPathOf(agentId: string): string | undefined {
    const main = this.sessions.get(agentId);
    if (main) return main.transcriptPath;
    for (const tracker of this.sessions.values()) {
      if (!agentId.startsWith(`${tracker.sessionId}:`)) continue;
      for (const sub of tracker.subs.values()) if (sub.id === agentId) return sub.file.path;
    }
    return undefined;
  }

  /** Waits for the pending prefix reads (tests). */
  idle(): Promise<void> {
    return this.prefixChain;
  }

  // ---------------------------------------------------------------- polling

  private safePoll(): void {
    try {
      this.poll(false);
    } catch (err) {
      log.warnOnce(`poll:${errMsg(err)}`, tr('Falha no ciclo de leitura: {0}', [errMsg(err)]));
    }
  }

  /** Accelerator: an fs.watch event brings the next cycle forward. */
  private schedule(): void {
    if (this.kick || this.stopped) return;
    const wait = Math.max(60, 150 - (this.now() - this.lastPollAt));
    this.kick = setTimeout(() => {
      this.kick = null;
      this.safePoll();
    }, wait);
    this.kick.unref?.();
  }

  poll(boot = false): void {
    this.lastPollAt = this.now();
    const seen = new Set<string>();
    for (const acc of this.opts.accounts.entries()) {
      let reader = this.readers.get(acc.dir);
      if (!reader) {
        reader = new RegistryReader(acc.dir, {
          checkPid: !this.opts.inDocker,
          isAlive: this.opts.isAlive,
          isWindowsAlive: this.opts.isWindowsAlive,
          platform: this.opts.platform,
        });
        this.readers.set(acc.dir, reader);
        this.watchDir(join(acc.dir, 'sessions'));
      }
      const res = reader.poll();
      const info: SourceInfo = { label: acc.id, path: acc.detected.configDir, sessions: res.entries.length, ok: res.ok };
      if (res.error) info.error = res.error;
      this.sourceInfo.set(acc.dir, info);
      for (const entry of res.entries) {
        const key = `${acc.id}:${entry.pid}`;
        seen.add(key);
        try {
          this.syncSession(key, acc.id, acc.dir, entry, boot);
        } catch (err) {
          log.warnOnce(`session:${key}:${errMsg(err)}`, tr('Sessão {0}: {1}', [key, errMsg(err)]));
        }
      }
    }
    const now = this.now();
    for (const [key, tracker] of [...this.sessions]) {
      if (seen.has(key)) {
        delete tracker.missingSince;
        continue;
      }
      // Disappears from the registry for an instant (file being rewritten)? Only close if it stays gone.
      tracker.missingSince ??= now;
      if (!boot && now - tracker.missingSince < CLOSE_AFTER_MISSING_MS) continue;
      this.closeWatchers(tracker);
      this.sessions.delete(key);
      this.opts.office.closeMain(key);
    }
  }

  private syncSession(key: string, accountId: string, dir: string, entry: RegistryEntry, boot: boolean): void {
    const office = this.opts.office;
    let tracker = this.sessions.get(key);
    if (!tracker) {
      tracker = this.newTracker(key, accountId, dir, entry);
      this.sessions.set(key, tracker);
      const entryStatus = registryStatus(entry);
      office.addMain({
        id: key,
        account: accountId,
        sessionId: entry.sessionId,
        cwd: officeCwd(entry, this.opts.platform ?? process.platform),
        role: entry.agent ? tr('Agente {0}', [entry.agent]) : tr('Agente principal'),
        startedAt: entry.startedAt ?? this.now(),
        status: entryStatus.status ?? 'idle',
        waitingFor: entryStatus.waitingFor,
      });
    } else if (tracker.sessionId !== entry.sessionId) {
      // /clear or /resume in the same process: same character, new transcript.
      for (const sub of tracker.subs.values()) office.completeSub(sub.id, { notify: false });
      this.closeWatchers(tracker);
      const fresh = this.newTracker(key, accountId, dir, entry);
      this.sessions.set(key, fresh);
      office.switchSession(key, entry.sessionId);
      tracker = fresh;
    }
    if (tracker.entry.cwd !== entry.cwd) office.moveMain(key, entry.cwd);
    tracker.entry = entry;
    this.pumpMain(tracker);
    this.scanSubagents(tracker, boot);
    this.pumpSubs(tracker);
    const now = this.now();
    const entryStatus = registryStatus(entry);
    // Shells die with the process: what started before it (resumed session) is not running.
    tracker.shells.prune(now, entry.startedAt);
    tracker.shells.holdForeground(entryStatus.status === 'waiting', now);
    this.publishShells(tracker);
    let status = entryStatus.status ?? statusFromTranscript(tracker.state, now);
    const writesShell = this.writesShellStatus(entry);
    if (entry.status === 'idle' && writesShell) {
      // This version writes "shell": "idle" guarantees there is no background Bash (what is left lost its completion).
      tracker.idleSince ??= now;
      if (now - tracker.idleSince >= IDLE_CLEARS_SHELLS_MS && tracker.shells.dropBackgroundShells(now)) this.publishShells(tracker);
    } else {
      delete tracker.idleSince;
      // Old CLIs do not write "shell": idle with a background Bash without notification = waiting for the shell.
      if (status === 'idle' && tracker.shells.hasBackgroundShell(now, SHELL_FALLBACK_MAX_AGE_MS)) status = 'shell';
    }
    if (status === 'shell' && tracker.shells.hasBackgroundShell(now, SHELL_MAX_AGE_MS) && !tracker.shells.awaitsBackgroundShell(now))
      status = 'idle';
    office.setStatus(key, status, entryStatus.waitingFor);
    office.fillWorkingActivity(key);
    office.fillShellActivity(key);
  }

  /** Does this session's version write "shell" in the registry? (learns from the sessions that already did) */
  private writesShellStatus(entry: RegistryEntry): boolean {
    if (!entry.version) return false;
    if (entry.status === 'shell' && compareVersions(entry.version, this.shellStatusVersion) < 0) this.shellStatusVersion = entry.version;
    return compareVersions(entry.version, this.shellStatusVersion) >= 0;
  }

  /**
   * Publishes the shells of each agent in the session. A background shell of a subagent that already left
   * keeps running: it shows up on the main agent (its registry counts those shells too).
   */
  private publishShells(tracker: SessionTracker): void {
    const office = this.opts.office;
    const byOwner = shellsByOwner(office, tracker.key, tracker.shells.list());
    office.setShells(tracker.key, byOwner.get(tracker.key) ?? []);
    for (const sub of tracker.subs.values()) office.setShells(sub.id, byOwner.get(sub.id) ?? []);
  }

  private newTracker(key: string, accountId: string, dir: string, entry: RegistryEntry): SessionTracker {
    return {
      key,
      accountId,
      dir,
      entry,
      sessionId: entry.sessionId,
      nextResolveAt: 0,
      state: createTranscriptState(),
      subs: new Map(),
      known: new Map(),
      spawns: new Map(),
      launched: new Map(),
      taskToTool: new Map(),
      runToTool: new Map(),
      finishedTools: new Set(),
      finishedAgents: new Set(),
      finishedRuns: new Set(),
      resumed: new Set(),
      journals: new Map(),
      shells: new ShellTracker(),
      workflowAgents: 0,
      lastSubScanAt: 0,
      scanned: false,
      watchers: [],
      watchingSubs: false,
    };
  }

  // ---------------------------------------------------------------- main transcript

  private resolveTranscript(tracker: SessionTracker): string | undefined {
    const now = this.now();
    if (now < tracker.nextResolveAt) return undefined;
    tracker.nextResolveAt = now + 3_000;
    const name = `${tracker.sessionId}.jsonl`;
    const projects = join(tracker.dir, 'projects');
    const expected = join(projects, encodeCwd(tracker.entry.cwd), name);
    if (existsSync(expected)) return expected;
    // Long paths may be abbreviated by Claude Code: search by sessionId.
    try {
      for (const projectDir of readdirSync(projects)) {
        const candidate = join(projects, projectDir, name);
        if (existsSync(candidate)) return candidate;
      }
    } catch {
      // projects/ does not exist yet
    }
    return undefined;
  }

  private pumpMain(tracker: SessionTracker): void {
    if (!tracker.tail) {
      const path = this.resolveTranscript(tracker);
      if (!path) return;
      tracker.transcriptPath = path;
      this.loadMain(tracker, path);
      this.watchSession(tracker);
      return;
    }
    for (let i = 0; i < 4; i++) {
      const chunk = tracker.tail.read();
      if (chunk.missing) {
        this.relocateTranscript(tracker);
        return;
      }
      if (chunk.reset) {
        log.warn(tr('Transcript da sessão {0} foi truncado/substituído; relendo.', [tracker.key]));
        this.loadMain(tracker, tracker.tail.path);
        return;
      }
      this.applyMainLines(tracker, chunk.lines, true);
      if (chunk.lines.length) this.applyMainSummary(tracker);
      if (!chunk.more) break;
    }
  }

  /**
   * The transcript disappeared from the known path: Claude Code moves it (with the session and subagents folder) when the
   * session changes cwd, such as when entering a worktree. Finds the new one by sessionId and keeps reading from the same point.
   */
  private relocateTranscript(tracker: SessionTracker): void {
    const from = tracker.transcriptPath;
    const target = this.resolveTranscript(tracker);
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
    this.closeWatchers(tracker);
    this.watchSession(tracker);
    log.info(tr('Sessão {0}: transcript mudou de pasta; seguindo em {1}.', [tracker.key, target]));
  }

  /** Reads the end of the transcript (≈1 MB) and schedules the read of the beginning in the background. */
  private loadMain(tracker: SessionTracker, path: string): void {
    const tail = new FileTail(path);
    const start = tail.seekTail(this.tailBytes);
    tracker.tail = tail;
    tracker.state = createTranscriptState({ trackPrefix: start > 0 });
    for (let i = 0; i < 64; i++) {
      const chunk = tail.read();
      this.applyMainLines(tracker, chunk.lines, false);
      if (!chunk.more) break;
    }
    tracker.customTitleFile = readCustomTitleFile(sessionDirOf(path));
    if (tracker.customTitleFile) tracker.state.customTitle ??= tracker.customTitleFile;
    this.applyMainSummary(tracker);
    const state = tracker.state;
    if (start > 0) {
      this.queuePrefix(
        path,
        start,
        state,
        (signals, older, shellEvents) => {
          if (this.sessions.get(tracker.key) !== tracker || tracker.state !== state) return;
          for (const sig of signals) this.applySignal(tracker, tracker.key, sig);
          this.mergeOlderShells(tracker, tracker.key, shellEvents);
          if (tracker.customTitleFile) state.customTitle ??= tracker.customTitleFile;
          this.applyMainSummary(tracker);
          // The end window (≈1 MB) may cover only minutes of a long session: completes the timeline.
          this.opts.office.mergeHistory(tracker.key, older);
        },
        { idPrefix: tracker.key, keepActivities: PREFIX_HISTORY },
      );
    }
  }

  /**
   * Applies a batch of main agent lines. Claude Code only writes the AskUserQuestion call together
   * with the answer: if the question arrives in the batch already answered, it becomes "Received your answer"
   * (in the right place in the feed) instead of a late "Asking a question".
   */
  private applyMainLines(tracker: SessionTracker, lines: string[], live: boolean): void {
    const results = lines.map((line) => parseWatchedLine(tracker.state, line, { idPrefix: tracker.key, now: this.now() }));
    for (const result of results) {
      for (const item of result.activities) {
        if (item.activity.kind === 'ask' && item.toolUseId && !tracker.state.pendingTools.has(item.toolUseId)) {
          item.activity = { ...item.activity, ...SPECIAL.answered(item.activity.detail) };
        }
      }
      this.applyResult(tracker, tracker.key, result, live);
    }
  }

  private applyMainSummary(tracker: SessionTracker): void {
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
    this.opts.office.applyTranscript(tracker.key, summary);
  }

  private queuePrefix(
    path: string,
    end: number,
    state: TranscriptState,
    done: (signals: TranscriptSignal[], older: Activity[], shellEvents: ShellEvent[]) => void,
    opts: { idPrefix?: string; keepActivities?: number } = {},
  ): void {
    const skip = new Set(state.firstMsgIds ?? []);
    this.prefixChain = this.prefixChain
      .then(async () => {
        if (this.stopped) return;
        const prefix = await scanPrefix(path, end, skip, opts);
        mergePrefix(state, prefix.state);
        done(prefix.signals, prefix.activities, prefix.shellEvents);
      })
      .catch((err) => log.warnOnce(`prefix:${path}`, tr('Não foi possível ler o início de um transcript ({0}).', [errMsg(err)])));
  }

  /**
   * Background shells left open at the start of the file (read after the end window):
   * they enter the tracker, unless the window has already shown their completion.
   */
  private mergeOlderShells(tracker: SessionTracker, owner: string, events: readonly ShellEvent[]): void {
    if (!events.length) return;
    const older = new ShellTracker();
    for (const event of events) applyShellSignal(older, owner, event.signal, event.at);
    if (tracker.shells.merge(older.openBackground())) tracker.shells.prune(this.now(), tracker.entry.startedAt);
  }

  /** Applies the activities and signals of a line (from the main agent or a subagent). */
  private applyResult(tracker: SessionTracker, agentId: string, result: LineResult, live: boolean): void {
    const office = this.opts.office;
    // The queue has already reported the end of this shell ('ShellDone'): delivering the same notification to the agent goes only
    // to the history, without taking the 'ShellDone' out of the balloon (the world celebrates through the current activity).
    const note = result.signals.find((sig) => sig.type === 'notification');
    const reported = note?.type === 'notification' && tracker.shells.reportedRecently(note, result.at);
    for (const item of result.activities) {
      const current = item.current && !(reported && item.activity.text === BACKGROUND_RESULT_TEXT);
      office.addActivity(agentId, item.activity, current, { feed: live });
    }
    for (const sig of result.signals) this.applySignal(tracker, agentId, sig, result.at, live);
  }

  private applySignal(tracker: SessionTracker, owner: string, sig: TranscriptSignal, timestamp = this.now(), live = true): void {
    const fin = applyShellSignal(tracker.shells, owner, sig, timestamp);
    if (fin) reportShellDone(this.opts.office, tracker.key, fin, live);
    switch (sig.type) {
      case 'spawn':
        tracker.spawns.set(sig.spawn.toolUseId, { ...sig.spawn, owner });
        if (tracker.spawns.size > MAX_SET) tracker.spawns.delete(tracker.spawns.keys().next().value as string);
        return;
      case 'launched':
        tracker.launched.set(sig.toolUseId, { agentId: sig.agentId, runId: sig.runId });
        if (sig.taskId) tracker.taskToTool.set(sig.taskId, sig.toolUseId);
        if (sig.runId) tracker.runToTool.set(sig.runId, sig.toolUseId);
        return;
      case 'finished':
        this.finishTool(tracker, sig.toolUseId);
        if (sig.agentId) addBounded(tracker.finishedAgents, sig.agentId);
        if (sig.runId) addBounded(tracker.finishedRuns, sig.runId);
        return;
      case 'notification': {
        const tool = sig.toolUseId ?? (sig.taskId ? tracker.taskToTool.get(sig.taskId) : undefined);
        if (tool) this.finishTool(tracker, tool);
        return;
      }
      case 'stopped': {
        const tool = tracker.taskToTool.get(sig.taskId);
        if (tool) this.finishTool(tracker, tool);
        return;
      }
      case 'github':
        // Only what arrives live animates the room; the initial load (boot, resumed session) goes to the history.
        this.opts.office.githubEvent(owner, sig.event, { key: sig.toolUseId, at: timestamp, live });
        return;
      default:
        return;
    }
  }

  private finishTool(tracker: SessionTracker, toolUseId: string): void {
    addBounded(tracker.finishedTools, toolUseId);
    const launch = tracker.launched.get(toolUseId);
    if (launch?.agentId) addBounded(tracker.finishedAgents, launch.agentId);
    if (launch?.runId) addBounded(tracker.finishedRuns, launch.runId);
  }

  // ---------------------------------------------------------------- subagents

  private isFinished(tracker: SessionTracker, file: SubagentFile, meta: SubagentMeta | undefined): boolean {
    if (meta?.finished) return true;
    if (tracker.resumed.has(file.agentId)) return false;
    if (meta?.toolUseId && tracker.finishedTools.has(meta.toolUseId)) return true;
    if (tracker.finishedAgents.has(file.agentId)) return true;
    if (file.runId) {
      if (tracker.finishedRuns.has(file.runId)) return true;
      const tool = tracker.runToTool.get(file.runId);
      if (tool && tracker.finishedTools.has(tool)) return true;
      if (this.journal(tracker, file.runId).get(file.agentId)?.done) return true;
    }
    return false;
  }

  private journal(tracker: SessionTracker, runId: string): Map<string, JournalAgent> {
    if (!tracker.transcriptPath) return new Map();
    const path = join(sessionDirOf(tracker.transcriptPath), 'subagents', 'workflows', runId, 'journal.jsonl');
    let size = -1;
    try {
      size = statSync(path).size;
    } catch {
      // workflow without a journal
    }
    const cached = tracker.journals.get(runId);
    if (cached && cached.size === size) return cached.agents;
    let agents = new Map<string, JournalAgent>();
    if (size >= 0) {
      try {
        agents = parseJournal(readFileSync(path, 'utf8'));
      } catch {
        // unreadable now: try again on the next cycle
      }
    }
    tracker.journals.set(runId, { size, agents });
    return agents;
  }

  private scanSubagents(tracker: SessionTracker, boot: boolean): void {
    if (!tracker.transcriptPath) return;
    const now = this.now();
    const busy = (tracker.entry.status !== 'idle' && tracker.entry.status !== 'shell') || tracker.subs.size > 0;
    if (!boot && !busy && now - tracker.lastSubScanAt < 5_000) return;
    tracker.lastSubScanAt = now;
    this.watchSubagents(tracker);
    const files = listSubagentFiles(sessionDirOf(tracker.transcriptPath));
    const workflowAgents = files.filter((agentFile) => agentFile.runId).length;
    if (workflowAgents !== tracker.workflowAgents) {
      tracker.workflowAgents = workflowAgents;
      this.applyMainSummary(tracker);
    }
    // First scan of the session (boot or resumed session): only those written recently get in —
    // or those still in the middle of a tool (e.g. a long command, without writing anything for minutes).
    const firstScan = !tracker.scanned;
    for (const file of files) {
      if (tracker.subs.has(file.agentId)) continue;
      let size: number;
      let mtimeMs: number;
      try {
        const fileStat = statSync(file.path);
        size = fileStat.size;
        mtimeMs = fileStat.mtimeMs;
      } catch {
        continue;
      }
      const known = tracker.known.get(file.path);
      if (known === undefined) {
        const stale = firstScan && now - mtimeMs > BOOT_RECENT_MS;
        // The meta is read once and passed on to openSub. An idle team member stays alive (openSub decides:
        // one from a previous process stays out); its check is cheap and comes before reading the end of the transcript.
        const meta = stale ? readSubagentMeta(file.metaPath) : undefined;
        if (stale && !isTeammate(meta) && !this.maybeStillRunning(tracker, file, now - mtimeMs)) {
          tracker.known.set(file.path, size);
          continue;
        }
        this.openSub(tracker, file, firstScan ? 'replay' : 'new', meta);
      } else if (size > known) {
        // Written again after leaving: resumed by SendMessage (the toolUseId is still the one of the concluded spawn).
        addBounded(tracker.resumed, file.agentId);
        this.openSub(tracker, file, 'regrown');
      }
    }
    tracker.scanned = true;
  }

  /**
   * Subagent quiet for more than BOOT_RECENT_MS on the first scan, but that may be working:
   * its last message called a tool that has not answered yet (long command) or the workflow
   * journal says it started and did not finish. The final decision stays with openSub (isFinished and
   * concludedByIdle, which waits up to PENDING_TOOL_TIMEOUT_MS with a pending tool).
   */
  private maybeStillRunning(tracker: SessionTracker, file: SubagentFile, quietMs: number): boolean {
    if (quietMs >= PENDING_TOOL_TIMEOUT_MS) return false;
    if (file.runId && !tracker.finishedRuns.has(file.runId)) {
      const j = this.journal(tracker, file.runId).get(file.agentId);
      if (j && !j.done) return true;
    }
    return pendingToolAtEnd(file.path);
  }

  /**
   * Puts a subagent in the office. 'new' = the file just appeared (everything is new);
   * 'replay' = it already existed when the session was opened; 'regrown' = written again after leaving.
   */
  private openSub(tracker: SessionTracker, file: SubagentFile, mode: 'new' | 'replay' | 'regrown', meta?: SubagentMeta): void {
    try {
      this.openSubUnsafe(tracker, file, mode, meta);
    } catch (err) {
      // Problematic file: ignore until its size changes again.
      try {
        tracker.known.set(file.path, statSync(file.path).size);
      } catch {
        tracker.known.set(file.path, 0);
      }
      log.warnOnce(`sub-open:${file.path}`, tr('Subagente {0} ignorado: {1}', [file.agentId, errMsg(err)]));
    }
  }

  private openSubUnsafe(tracker: SessionTracker, file: SubagentFile, mode: 'new' | 'replay' | 'regrown', knownMeta?: SubagentMeta): void {
    const office = this.opts.office;
    const now = this.now();
    const meta = knownMeta ?? readSubagentMeta(file.metaPath);
    const tail = new FileTail(file.path);
    // New and small file: seekTail returns 0 and reads everything; large: only the end.
    const start = tail.seekTail(this.tailBytes);
    const state = createTranscriptState({ trackPrefix: start > 0 });
    const id = `${tracker.sessionId}:${file.agentId}`;
    const results: LineResult[] = [];
    for (let i = 0; i < 64; i++) {
      const chunk = tail.read();
      for (const line of chunk.lines) results.push(parseWatchedLine(state, line, { idPrefix: id, now }));
      if (!chunk.more) break;
    }
    const teammate = isTeammate(meta);
    const quiet =
      mode !== 'new' && concludedByIdle({ now, lastWriteAt: tail.mtimeMs, ended: state.ended, pendingTool: state.pendingTools.size > 0 });
    // A quiet team member is idle, not concluded; it only dies with the shutdown or with the process.
    const finished =
      this.isFinished(tracker, file, meta) ||
      (teammate && state.shutdown === true) ||
      (teammate ? this.teammateFromOlderProcess(tracker, tail.mtimeMs, mode === 'replay' && quiet) : quiet);
    if (finished) {
      tracker.resumed.delete(file.agentId);
      tracker.known.set(file.path, tail.size);
      return;
    }
    const spawn = meta?.toolUseId ? tracker.spawns.get(meta.toolUseId) : undefined;
    const parentId =
      spawn && spawn.owner !== tracker.key && office.has(spawn.owner) && !office.isSubDone(spawn.owner) ? spawn.owner : tracker.key;
    const journalLabel = file.runId ? this.journal(tracker, file.runId).get(file.agentId)?.label : undefined;
    const title = meta?.description ?? spawn?.description ?? journalLabel;
    const background = meta?.requestShape ? meta.requestShape !== 'foreground' || !!spawn?.background : !!spawn?.background;
    const added = office.addSub({
      id,
      parentId,
      sessionId: tracker.sessionId,
      role: subagentRole(meta, spawn?.subagentType),
      subagentType: subagentTypeOf(meta, spawn?.subagentType),
      title,
      background,
      startedAt: state.firstAt ?? now,
      idle: teammate && quiet,
    });
    if (!added) return;
    tracker.known.delete(file.path);
    const sub: SubTracker = { agentId: file.agentId, id, file, meta, tail, state };
    tracker.subs.set(file.agentId, sub);
    for (const result of results) this.applyResult(tracker, id, result, mode === 'new');
    this.applySubSummary(sub);
    if (start > 0)
      this.queuePrefix(file.path, start, state, (_signals, _older, shellEvents) => {
        if (tracker.subs.get(file.agentId) !== sub) return;
        this.applySubSummary(sub);
        this.mergeOlderShells(tracker, id, shellEvents);
      });
  }

  /**
   * Team member last written before the current process started (resumed session): it is already dead.
   * Without the process start in the registry there is no way to know; so, when reopening the session, what is already quiet
   * (`replayQuiet`) is treated as from a previous process, the behavior from before idle members.
   */
  private teammateFromOlderProcess(tracker: SessionTracker, lastWriteAt: number, replayQuiet: boolean): boolean {
    const processStartedAt = tracker.entry.startedAt;
    return processStartedAt !== undefined ? lastWriteAt < processStartedAt : replayQuiet;
  }

  private applySubSummary(sub: SubTracker): void {
    const state = sub.state;
    const summary: TranscriptSummary = { tasks: state.tasks, stats: { ...state.stats } };
    if (state.firstAt !== undefined) summary.firstAt = state.firstAt;
    if (state.model) summary.model = state.model;
    if (state.gitBranch) summary.gitBranch = state.gitBranch;
    if (state.permissionMode) summary.permissionMode = state.permissionMode;
    if (state.lastAt !== undefined) summary.lastAt = state.lastAt;
    this.opts.office.applyTranscript(sub.id, summary);
  }

  private pumpSubs(tracker: SessionTracker): void {
    const office = this.opts.office;
    const now = this.now();
    for (const sub of [...tracker.subs.values()]) {
      if (!office.has(sub.id)) {
        // Already left the office (grace period over).
        tracker.subs.delete(sub.agentId);
        tracker.known.set(sub.file.path, sub.tail.size);
        continue;
      }
      // Re-read every cycle: "finished" enters when the subagent stops and leaves when it is resumed.
      sub.meta = readSubagentMeta(sub.file.metaPath) ?? sub.meta;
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
          this.applyResult(tracker, sub.id, res, true);
        }
        if (chunk.lines.length) this.applySubSummary(sub);
        if (!chunk.more) break;
      }
      if (office.isSubDone(sub.id)) {
        const since = office.get(sub.id)?.statusSince ?? now;
        const stopped = sub.meta?.finished || (isTeammate(sub.meta) && sub.state.shutdown) || this.isFinished(tracker, sub.file, sub.meta);
        if (fresh > 0 && now - since > 3_000 && !stopped) {
          // Wrote again after concluding (resumed still within the grace period).
          addBounded(tracker.resumed, sub.agentId);
          office.reactivateSub(sub.id);
        }
        continue;
      }
      const finished = this.isFinished(tracker, sub.file, sub.meta) || (isTeammate(sub.meta) && sub.state.shutdown === true);
      const quiet = () =>
        concludedByIdle({ now, lastWriteAt: sub.tail.mtimeMs, ended: sub.state.ended, pendingTool: sub.state.pendingTools.size > 0 });
      if (!finished && isTeammate(sub.meta)) {
        // Team member: finished the turn = idle at the desk, waiting for the next message.
        const status = office.get(sub.id)?.status;
        if (fresh > 0 && status === 'idle') {
          office.setStatus(sub.id, 'working');
        } else if (status === 'working' && quiet()) {
          office.setStatus(sub.id, 'idle');
          tracker.shells.endForeground(sub.id, now);
        }
        continue;
      }
      if (finished || quiet()) {
        tracker.resumed.delete(sub.agentId);
        office.completeSub(sub.id);
        // Concluded: nothing of it runs in the foreground (what is in the background goes to the main agent).
        tracker.shells.endForeground(sub.id, now);
      }
    }
  }

  // ---------------------------------------------------------------- fs.watch (accelerator)

  private watchDir(dir: string): void {
    if (!this.useWatch || this.dirWatchers.has(dir)) return;
    try {
      const w = watch(dir, { persistent: false }, () => this.schedule());
      w.on('error', () => {
        w.close();
        this.dirWatchers.delete(dir);
      });
      this.dirWatchers.set(dir, w);
    } catch {
      // no support/folder does not exist: polling covers it
    }
  }

  private addWatch(tracker: SessionTracker, path: string, recursive: boolean): boolean {
    try {
      const w = watch(path, { persistent: false, recursive }, () => this.schedule());
      w.on('error', () => w.close());
      tracker.watchers.push(w);
      return true;
    } catch {
      return false; // no support: polling covers it
    }
  }

  private watchSession(tracker: SessionTracker): void {
    if (!this.useWatch || !tracker.transcriptPath) return;
    this.addWatch(tracker, tracker.transcriptPath, false);
    this.watchSubagents(tracker);
  }

  private watchSubagents(tracker: SessionTracker): void {
    if (!this.useWatch || tracker.watchingSubs || !tracker.transcriptPath) return;
    const subDir = join(sessionDirOf(tracker.transcriptPath), 'subagents');
    if (existsSync(subDir)) tracker.watchingSubs = this.addWatch(tracker, subDir, true);
  }

  private closeWatchers(tracker: SessionTracker): void {
    for (const w of tracker.watchers) w.close();
    tracker.watchers = [];
    tracker.watchingSubs = false;
  }
}

/** End of the transcript read to find out whether there is a tool without a result (without building activities). */
const PENDING_PROBE_BYTES = 256 * 1024;

/** Did the last transcript message call a tool that has not had a result yet? */
export function pendingToolAtEnd(path: string): boolean {
  try {
    const tail = new FileTail(path);
    tail.seekTail(PENDING_PROBE_BYTES);
    const state = createTranscriptState();
    for (let i = 0; i < 8; i++) {
      const chunk = tail.read();
      for (const line of chunk.lines) parseLine(state, line, { idPrefix: '', now: 0, activities: false });
      if (!chunk.more) break;
    }
    return state.pendingTools.size > 0 && !state.ended;
  } catch {
    return false;
  }
}

/** <session>/custom-title.json {"customTitle": "..."} (title given with /rename). */
export function readCustomTitleFile(sessionDir: string): string | undefined {
  try {
    const j = JSON.parse(readFileSync(join(sessionDir, 'custom-title.json'), 'utf8')) as { customTitle?: unknown };
    return typeof j.customTitle === 'string' && j.customTitle.trim() ? j.customTitle.trim() : undefined;
  } catch {
    return undefined;
  }
}
