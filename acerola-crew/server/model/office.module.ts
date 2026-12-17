// Office model: agents (real and demo), rooms, feed and notices.
// The source observers (sources/watcher.ts) call the mutation methods; the SSE hub
// calls commit() (throttled) to get the new snapshot, the feed and the pending notices.
import type {
  AccountInfo,
  Activity,
  AgentDetail,
  AgentInfo,
  AgentStats,
  AgentStatus,
  EngineInfo,
  FeedItem,
  Notice,
  NoticeLevel,
  OfficeSnapshot,
  PendingReply,
  PermissionDecision,
  PermissionRequestInfo,
  Provider,
  PtyInfo,
  PtyStatus,
  RoomInfo,
  ShellJob,
  SourceInfo,
  TaskItem,
} from '../../shared/types.type';
import { SHELL_WAIT_TOOL, SPECIAL, type ShellOutcome } from '../../shared/activity/activity.module';
import { nameKey, type AppearanceParts } from '../../shared/appearance/appearance.module';
import { DemoSimulator } from '../../shared/demo/simulator/simulator.module';
import { describeGitHubEvent, githubEventKey, RoomEffects, type GitHubEvent } from '../../shared/github.module';
import { hash32 } from '../../shared/hash.util';
import { nameFromType, uniqueName } from '../../shared/names.module';
import { applyPermission } from '../permissions/registry.module';
import type { NameStore, StoredCharacter } from './names.module';
import { ROOM_NAME_MAX } from './room-aliases.module';
import { normalizeCwd, roomDisplayNames, SlotAllocator } from './rooms.module';
import { tr } from '../../shared/i18n.module';

/** Grace period before a closed main session leaves the office, in milliseconds. */
export const OFFLINE_GRACE_MS = 20_000;
/** Grace period before a finished subagent leaves its room, in milliseconds. */
export const DONE_GRACE_MS = 25_000;
/** Cooldown before a freed room slot is given out again, in milliseconds. */
export const SLOT_COOLDOWN_MS = 30_000;
/** Window in which a repeated notice is dropped, in milliseconds (the default). */
export const NOTICE_DEDUPE_MS = 10_000;
/** "Waiting for the shell" notice: at most one every 10 min per agent. */
export const SHELL_NOTICE_DEDUPE_MS = 600_000;
/** GitHub event older than this (an old line read again) does not animate the room or raise a notice. */
export const GITHUB_LIVE_MS = 120_000;
const RECENT_LIMIT = 30;
/**
 * Activities per agent that go in the snapshot (SSE). The whole snapshot goes out on every change, and the full `recent`
 * was ~87% of it; the long timeline comes from GET /api/agents/:id, and the feed already sends each activity separately.
 */
export const SNAPSHOT_RECENT = 8;
const HISTORY_LIMIT = 200;
const FEED_LIMIT = 200;

/** Everything the office gets from outside: names, sources, accounts and the optional features. */
export interface OfficeDeps {
  names: NameStore;
  /** Name the user chose for the folder's room (model/room-aliases.ts), if any. */
  roomAlias?: (path: string) => string | undefined;
  /** Names the room after the title of the main session when there is no alias (CREW_ROOM_TITLES). */
  roomTitles?: boolean;
  version: string;
  /** Build of the served client (see OfficeSnapshot.meta.build); absent in dev mode and in tests. */
  build?: () => string | undefined;
  startedAt: number;
  /** Real accounts, with the number of open sessions of each. */
  accounts: (sessions: ReadonlyMap<string, number>) => AccountInfo[];
  /** The file store is on (see meta.files). */
  files?: boolean;
  /** Engines with the names the user chose; without it the snapshot carries none and the client uses the built-in names. */
  engines?: () => EngineInfo[];
  sources: () => SourceInfo[];
  /** Friendly name of the account (e.g. "Conta D") for the notices. */
  accountName: (id: string) => string | undefined;
  /** Terminal turned on (see OfficeSnapshot.meta.terminal and ServerConfig.terminal). */
  terminal?: boolean;
  /** Pending permission requests per agent (PermissionRegistry.snapshot), put in the snapshot. */
  permissions?: () => ReadonlyMap<string, PermissionRequestInfo>;
  /**
   * Agents whose session the message registry sees connected (MessageRegistry.reachable): they become AgentInfo.canMessage.
   * Absent = messages through the office turned off (OfficeSnapshot.meta.messages).
   */
  messages?: () => ReadonlySet<string>;
  /** Interactive terminals (PtyManager): the feature's state and the open ones. */
  ptys?: () => { status: PtyStatus; list: PtyInfo[] };
  now?: () => number;
}

/** What the transcript knows about the agent (applied at once). */
export interface TranscriptSummary {
  title?: string;
  tasks: TaskItem[];
  /** End-of-turn question waiting for an answer (AgentInfo.reply). */
  reply?: PendingReply;
  stats: AgentStats;
  model?: string;
  gitBranch?: string;
  permissionMode?: string;
  /** First known event (subagents: the real start, after reading the start of the file). */
  firstAt?: number;
  lastAt?: number;
}

/** Data to register a main agent (a session) in its room. */
export interface MainInput {
  id: string;
  /** Tool of the agent (AgentInfo.provider); absent = 'claude'. Subagents inherit the main agent's. */
  provider?: Provider;
  account: string;
  sessionId: string;
  cwd: string;
  role: string;
  startedAt: number;
  status: AgentStatus;
  waitingFor?: string;
}

/** Data to register a subagent under its parent agent. */
export interface SubInput {
  id: string;
  parentId: string;
  sessionId: string;
  role: string;
  /** Type of the subagent ("code-reviewer"), when the call named one: it becomes the character's name. */
  subagentType?: string;
  title?: string;
  background: boolean;
  startedAt: number;
  /** Enters idle (a team member waiting for the next task). */
  idle?: boolean;
  /** Tool of the subagent when it is not its parent's (e.g. OpenCode under a Claude Code agent); absent = the parent's. */
  provider?: Provider;
  /** Account of the subagent when it is not its parent's (OpenCode under a Claude Code agent: the tokens go to its account); absent = the parent's. */
  account?: string;
}

interface AgentRecord {
  info: AgentInfo;
  history: Activity[];
  removeAt?: number;
  /** Start of the current turn (for the "finished in X" activity). */
  turnStart?: number;
  /** "Done" activity synthesized by the status change (replaced by the transcript's, if it comes). */
  synthDone?: { id: string; at: number };
  /** "Needs you" activity synthesized; when leaving the wait, the previous activity becomes the current one again. */
  synthWait?: { id: string; prev?: Activity };
  /** "Waiting for the shell" bubble synthesized in this episode of the 'shell' status (and the activity it covered). */
  shellWait?: { id: string; prev?: Activity };
}

/** What finished (for the 'ShellDone' activity and its notice). */
export interface ShellDoneInput {
  /** Id of the job (background task or tool_use): makes the activity idempotent when re-read. */
  id: string;
  label: string;
  startedAt: number;
  command?: string;
}

/** Character chosen in the editor (already validated: see shared/appearance.ts). */
export interface CharacterInput {
  name: string;
  seed: number;
  parts: AppearanceParts;
}

/** Outcome of an editor change: 'ok', 'not-found' (no such main agent), or 'conflict' with the reason. */
export type CharacterResult = { result: 'ok' } | { result: 'not-found' } | { result: 'conflict'; message: string };

/** What commit() hands the hub: the snapshot, whether it changed, and the feed and notices to send. */
export interface CommitResult {
  snapshot: OfficeSnapshot;
  changed: boolean;
  feed: FeedItem[];
  notices: Notice[];
}

type NoticeKind = 'arrive' | 'room' | 'wait' | 'deliver' | 'done' | 'leave' | 'shell' | 'shellDone' | 'github' | 'character';

/** A question still without an answer (its bubble already says the agent is waiting for you). */
function isOpenQuestion(activity: Activity | undefined): boolean {
  return activity?.kind === 'ask' && activity.text !== SPECIAL.answered().text;
}

function zeroStats(): AgentStats {
  return { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 };
}

function cloneAgent(agent: AgentInfo): AgentInfo {
  const copy: AgentInfo = {
    ...agent,
    recent: agent.recent.slice(),
    tasks: agent.tasks.map((task) => ({ ...task })),
    stats: { ...agent.stats },
  };
  if (agent.shells) copy.shells = agent.shells.map((j) => ({ ...j }));
  if (agent.parts) copy.parts = { ...agent.parts };
  return copy;
}

/**
 * Names in use, compared without distinguishing case or Unicode form: pickName and NameStore.assign only call `has`, so
 * "Ana" (saved or from the pool) counts as taken when "ana" was chosen for a room.
 */
class NameSet extends Set<string> {
  private folded = new Set<string>();
  override add(name: string): this {
    // The Set constructor calls add before the fields exist: only use `new NameSet()` without arguments.
    this.folded?.add(nameKey(name));
    return super.add(name);
  }
  override has(name: string): boolean {
    return this.folded.has(nameKey(name));
  }
}

const byStart = (first: ShellJob, second: ShellJob) => first.startedAt - second.startedAt || first.id.localeCompare(second.id);

/** The office model: holds the agents, rooms, feed and notices, and builds the snapshot the client draws. */
export class Office {
  private agents = new Map<string, AgentRecord>();
  private rooms = new Map<string, { path: string; createdAt: number }>();
  private slots = new SlotAllocator(SLOT_COOLDOWN_MS);
  private roomNames = new Map<string, string>();
  private feed: FeedItem[] = [];
  private pendingFeed: FeedItem[] = [];
  private pendingNotices: Notice[] = [];
  private noticeAt = new Map<string, number>();
  private listeners = new Set<() => void>();
  private rev = 0;
  private dirty = true;
  private last: OfficeSnapshot | null = null;
  private demo: DemoSimulator | null = null;
  private demoSnap: OfficeSnapshot | null = null;
  private booting = false;
  /** Sessions booting now (beginBoot/endBoot counted): the boot only ends when all of them are done. */
  private bootDepth = 0;
  private bootFeed: FeedItem[] = [];
  /** Party/alarm of the rooms (GitHub events). */
  private effects = new RoomEffects();
  private seq = 0;
  private readonly now: () => number;

  constructor(private readonly deps: OfficeDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Called (synchronously) whenever something changes; the hub decides when to call commit(). */
  onChange(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => void this.listeners.delete(callback);
  }

  markDirty(): void {
    this.dirty = true;
    this.listeners.forEach((callback) => callback());
  }

  // ---------------------------------------------------------------- boot

  /**
   * During the boot: no notices; the feed is assembled in chronological order at the end. Counted: each agent source
   * (sources/source.ts) calls beginBoot when it starts rebuilding the open sessions and endBoot when it finishes (in a
   * `finally`, including if the boot is async); the office only becomes "ready" (feed sorted, waiting bubbles, no late
   * notices) when the last one finishes.
   */
  beginBoot(): void {
    if (this.bootDepth++ > 0) return;
    this.booting = true;
    this.bootFeed = [];
  }

  endBoot(): void {
    if (this.bootDepth === 0) return; // endBoot without beginBoot: ignored
    if (--this.bootDepth > 0) return;
    this.booting = false;
    const sorted = this.bootFeed.sort((first, second) => first.activity.at - second.activity.at).slice(-FEED_LIMIT);
    this.bootFeed = [];
    this.feed = [...this.feed, ...sorted].slice(-FEED_LIMIT);
    // Whoever was already waiting for you when the server came up gets the "Needs you" bubble
    // (during the boot nothing is synthesized; no notice, because it is not news).
    for (const rec of this.agents.values()) {
      const info = rec.info;
      if (info.status !== 'waiting' || rec.synthWait || isOpenQuestion(info.activity)) continue;
      const prev = info.activity;
      const act: Activity = { id: `${info.id}#wait:${++this.seq}`, at: info.statusSince, ...SPECIAL.waiting(info.waitingFor) };
      this.addActivity(info.id, act, true, { feed: false });
      rec.synthWait = prev ? { id: act.id, prev } : { id: act.id };
    }
    this.markDirty();
  }

  /** Some source is still booting now. */
  isBooting(): boolean {
    return this.booting;
  }

  // ---------------------------------------------------------------- queries

  has(id: string): boolean {
    return this.agents.has(id);
  }

  get(id: string): AgentInfo | undefined {
    return this.agents.get(id)?.info;
  }

  /** Present real agents (including during the grace period). */
  list(): AgentInfo[] {
    return [...this.agents.values()].map((record) => record.info);
  }

  /** Folder of the room's project (original cwd, not normalized). */
  roomPath(roomId: string): string | undefined {
    return this.rooms.get(roomId)?.path;
  }

  roomName(roomId: string): string {
    return this.roomNames.get(roomId) ?? roomId.split('/').filter(Boolean).pop() ?? roomId;
  }

  detail(id: string): AgentDetail | undefined {
    const rec = this.agents.get(id);
    if (rec) return { agent: cloneAgent(rec.info), history: rec.history.slice() };
    const demo = this.demoSnap?.agents.find((agent) => agent.id === id);
    return demo ? { agent: cloneAgent(demo), history: demo.recent.slice() } : undefined;
  }

  recentFeed(count: number): FeedItem[] {
    return this.feed.slice(-count);
  }

  isDemo(): boolean {
    return this.demo !== null;
  }

  // ---------------------------------------------------------------- main agents

  addMain(input: MainInput): void {
    const now = this.now();
    const existing = this.agents.get(input.id);
    if (existing) {
      // Session that came back during the grace period.
      delete existing.removeAt;
      this.setStatus(input.id, input.status, input.waitingFor);
      return;
    }
    const roomId = normalizeCwd(input.cwd);
    this.ensureRoom(roomId, now);
    const chosen = this.roomCharacter(roomId, input.id, input.sessionId);
    // The same session resumed in another process (e.g. "Take over here") keeps the name, even with the old process
    // still leaving the office.
    const person = chosen ?? this.deps.names.assign(input.sessionId, this.takenNames(undefined, input.sessionId));
    // The appearance also belongs to the session (not the process): reopened with --resume, the conversation comes back with the same look.
    const saved = chosen ? undefined : this.deps.names.appearance(input.sessionId);
    const info: AgentInfo = {
      id: input.id,
      kind: 'main',
      roomId,
      name: person.name,
      look: person.look,
      role: input.role,
      sessionId: input.sessionId,
      account: input.account,
      status: input.status,
      recent: [],
      tasks: [],
      startedAt: input.startedAt,
      lastEventAt: input.startedAt,
      statusSince: now,
      stats: zeroStats(),
      seed: chosen?.seed ?? saved?.seed ?? hash32(input.id),
    };
    if (input.provider && input.provider !== 'claude') info.provider = input.provider;
    if (chosen) {
      info.custom = true;
      if (chosen.parts) info.parts = { ...chosen.parts };
    } else if (saved) {
      if (saved.parts) info.parts = { ...saved.parts };
    } else {
      this.deps.names.setAppearance(input.sessionId, { seed: info.seed });
    }
    if (input.status === 'waiting') info.waitingFor = input.waitingFor ?? tr('responder no terminal');
    const rec: AgentRecord = { info, history: [] };
    if (input.status === 'working') rec.turnStart = now;
    this.agents.set(input.id, rec);
    const acc = this.deps.accountName(input.account);
    this.notice(
      'arrive',
      input.id,
      'info',
      tr('👋 {0} chegou em {1}{2}', [info.name, this.roomName(roomId), acc ? ` (${acc})` : '']),
      roomId,
    );
    this.markDirty();
  }

  /**
   * The session changed folder (went into a worktree, for example): the main agent and its subagents go to the room of
   * the new cwd, and the old room goes away if it was left empty.
   */
  moveMain(id: string, cwd: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.kind !== 'main') return;
    const roomId = normalizeCwd(cwd);
    const from = rec.info.roomId;
    if (roomId === from) return;
    const now = this.now();
    this.ensureRoom(roomId, now);
    const family = new Set([id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const record of this.agents.values()) {
        if (record.info.parentId && family.has(record.info.parentId) && !family.has(record.info.id)) {
          family.add(record.info.id);
          grew = true;
        }
      }
    }
    for (const member of family) {
      const record = this.agents.get(member);
      if (record) record.info.roomId = roomId;
    }
    this.dropEmptyRooms();
    this.notice('arrive', id, 'info', tr('🚚 {0} foi para {1}', [rec.info.name, this.roomName(roomId)]), roomId);
    this.markDirty();
  }

  /** Same process, new session (/clear, /resume): the character stays, tasks and numbers reset. */
  switchSession(id: string, sessionId: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.sessionId === sessionId) return;
    const info = rec.info;
    // Project character: the chosen name does not become the drawn name of the new session, and the new session becomes its owner
    // (if another agent of the room saved last, the owner is that one and it stays as it is).
    if (info.custom) {
      const owner = this.deps.names.character(info.roomId)?.owner;
      if (owner === undefined || owner === info.sessionId) this.deps.names.claimCharacter(info.roomId, sessionId);
    } else {
      this.deps.names.remember(sessionId, { name: info.name, look: info.look }, { seed: info.seed, parts: info.parts });
    }
    info.sessionId = sessionId;
    info.tasks = [];
    info.stats = zeroStats();
    delete info.title;
    this.addActivity(id, { id: `${id}#clear:${++this.seq}`, at: this.now(), ...SPECIAL.cleared() }, true);
    this.markDirty();
  }

  setStatus(id: string, status: AgentStatus, waitingFor?: string): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    const prev = info.status;
    const reason = status === 'waiting' ? (waitingFor ?? tr('responder no terminal')) : undefined;
    if (prev === status && info.waitingFor === reason) return;
    const now = this.now();
    if (prev !== status) {
      info.status = status;
      info.statusSince = now;
    }
    if (reason) info.waitingFor = reason;
    else delete info.waitingFor;
    const room = this.roomName(info.roomId);

    if (status === 'working' && (prev === 'idle' || prev === 'shell' || rec.turnStart === undefined)) rec.turnStart = now;
    if (status === 'shell' && prev !== 'shell') {
      // The turn ended with shell(s) running: the bubble (fillShellActivity) and the notice talk about the wait, not about "done".
      const { label } = this.shellSummary(rec);
      this.notice(
        'shell',
        id,
        'info',
        tr('⏳ {0} está esperando o shell em {1}{2}', [info.name, room, label ? `: ${label}` : '']),
        info.roomId,
        {
          dedupeMs: SHELL_NOTICE_DEDUPE_MS,
        },
      );
    }
    if (prev === 'shell' && status !== 'shell' && rec.shellWait) {
      // Left the wait with nothing new in the transcript: go back to showing what was there before the synthesized bubble.
      if (info.activity?.id === rec.shellWait.id && rec.shellWait.prev) info.activity = rec.shellWait.prev;
      delete rec.shellWait;
    }
    if (status === 'waiting' && prev !== 'waiting') {
      if (!this.booting && !isOpenQuestion(info.activity)) {
        const prevActivity = info.activity;
        const act: Activity = { id: `${id}#wait:${++this.seq}`, at: now, ...SPECIAL.waiting(reason) };
        this.addActivity(id, act, true);
        rec.synthWait = prevActivity ? { id: act.id, prev: prevActivity } : { id: act.id };
      }
      this.notice('wait', id, 'alert', tr('✋ {0} precisa de você em {1}: {2}', [info.name, room, reason]), info.roomId);
    }
    if (prev === 'waiting' && status !== 'waiting' && rec.synthWait) {
      // Left the wait with nothing new in the transcript: go back to showing what it was doing.
      if (info.activity?.id === rec.synthWait.id && rec.synthWait.prev) info.activity = rec.synthWait.prev;
      delete rec.synthWait;
    }
    if (prev === 'working' && status === 'idle') {
      const cur = info.activity;
      const interrupted = cur?.kind === 'wait' && cur.text === SPECIAL.interrupted().text;
      if (!this.booting && cur?.kind !== 'done' && !interrupted) {
        const act: Activity = {
          id: `${id}#done:${++this.seq}`,
          at: now,
          ...SPECIAL.turnDone(rec.turnStart ? now - rec.turnStart : undefined),
        };
        if (rec.turnStart) act.durationMs = now - rec.turnStart;
        this.addActivity(id, act, true);
        rec.synthDone = { id: act.id, at: now };
      }
      this.notice('done', id, 'success', tr('✅ {0} concluiu em {1}', [info.name, room]), info.roomId);
    }
    this.markDirty();
  }

  /**
   * Busy, but the transcript has said nothing new for a while (the last activity is the end of the previous turn, e.g.
   * waiting for background subagents): shows something coherent with "working".
   */
  fillWorkingActivity(id: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.status !== 'working') return;
    const cur = rec.info.activity;
    const now = this.now();
    if (cur && (cur.kind !== 'done' || now - cur.at < 15_000)) return;
    // Stuck on a foreground command (no result yet): it is not "thinking", it is waiting for the command.
    if (rec.info.shells?.some((j) => !j.background)) return;
    const busySubs = [...this.agents.values()].some((record) => record.info.parentId === id && record.info.status === 'working');
    const desc = busySubs ? SPECIAL.supervising() : SPECIAL.think();
    this.addActivity(id, { id: `${id}#busy:${++this.seq}`, at: now, ...desc }, true, { filler: true });
  }

  // ---------------------------------------------------------------- shells

  /** Shells the agent is waiting for (empty list = none; the field disappears from the snapshot). */
  setShells(id: string, jobs: readonly ShellJob[]): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    if (info.status === 'offline' || (info.kind === 'sub' && info.status === 'done')) jobs = [];
    const next = jobs.length ? jobs.map((j) => ({ ...j })).sort(byStart) : undefined;
    if (JSON.stringify(info.shells) === JSON.stringify(next)) return;
    if (next) info.shells = next;
    else delete info.shells;
    this.markDirty();
  }

  /**
   * Status 'shell': the bubble shows "Waiting for the shell: <label>" — never the "Done in …" of the end of the turn.
   * It only covers what was left behind (end of turn, activities before the wait, the bubble itself with another
   * label); what happens during the wait (e.g. the end of one of the shells) keeps showing.
   * The first bubble of each wait goes to the feed; the updates do not.
   */
  fillShellActivity(id: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.status !== 'shell') return;
    const info = rec.info;
    const { label, count, detail } = this.shellSummary(rec);
    const desc = SPECIAL.waitingShell(label, count, detail);
    const cur = info.activity;
    const mine = cur?.tool === SHELL_WAIT_TOOL;
    if (mine && cur.text === desc.text) return;
    if (cur && !mine && cur.kind !== 'done' && cur.at > info.statusSince) return;
    const now = this.now();
    const act: Activity = { id: `${id}#shell-wait:${++this.seq}`, at: Math.max(now, info.statusSince), ...desc };
    const first = !rec.shellWait;
    const prev = mine ? rec.shellWait?.prev : cur;
    this.addActivity(id, act, true, { filler: !first || this.booting });
    rec.shellWait = prev ? { id: act.id, prev } : { id: act.id };
  }

  /**
   * A background shell finished: a 'ShellDone' activity (the world celebrates; `error` = failed/killed) and a success or
   * failure notice. `live: false` = re-reading the past (history only, no notice).
   */
  shellDone(
    id: string,
    job: ShellDoneInput,
    outcome: ShellOutcome,
    endedAt: number,
    opts: { live?: boolean; summary?: string } = {},
  ): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    const live = opts.live !== false;
    const durationMs = Math.max(0, endedAt - job.startedAt);
    const act: Activity = {
      id: `${id}#shell-done:${job.id}`,
      at: endedAt,
      ...SPECIAL.shellDone(job.label, outcome, durationMs, opts.summary ?? job.command),
    };
    if (outcome === 'ok') act.durationMs = durationMs;
    this.addActivity(id, act, true, { feed: live });
    if (!live || outcome === 'killed') return;
    const room = this.roomName(info.roomId);
    const text =
      outcome === 'ok'
        ? tr('✅ {0}: shell terminou em {1} — {2}', [info.name, room, job.label])
        : tr('❌ {0}: shell falhou em {1} — {2}', [info.name, room, job.label]);
    this.notice('shellDone', id, outcome === 'ok' ? 'success' : 'warn', text, info.roomId, { dedupeKey: `${id}|shellDone|${job.id}` });
  }

  /**
   * GitHub event seen in the transcript (PR opened/merged, push, CI, release; see shared/github.ts): an activity in the
   * history and, live, a notice and an effect in the room (party or alarm). `key` (the tool_use) makes the activity
   * idempotent when re-read; `live: false` or an old line = history only.
   */
  githubEvent(id: string, event: GitHubEvent, opts: { key: string; at: number; live?: boolean }): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    const now = this.now();
    const live = opts.live !== false && !this.booting && now - opts.at < GITHUB_LIVE_MS;
    const described = describeGitHubEvent(event, info.name, this.roomName(info.roomId));
    this.addActivity(id, { id: `${id}#gh:${opts.key}:${event.kind}`, at: opts.at, ...described.activity }, true, { feed: live });
    if (!live) return;
    // the same CI seen again (gh run view after the watch) does not repeat the notice for 2 min
    const isCiEvent = event.kind === 'ci_failed' || event.kind === 'ci_passed';
    this.notice('github', id, described.level, described.notice, info.roomId, {
      dedupeKey: `${info.roomId}|gh|${githubEventKey(event)}`,
      dedupeMs: isCiEvent ? 120_000 : NOTICE_DEDUPE_MS,
    });
    if (this.effects.apply(info.roomId, event, now, id)) this.markDirty();
  }

  /** Label of the oldest shell (Bash before Monitor), how many there are, and the detail (command). */
  private shellSummary(rec: AgentRecord): { label?: string; count: number; detail?: string } {
    let jobs = rec.info.shells ?? [];
    if (!jobs.length) {
      // No own shells known: some subagent may have started the command.
      jobs = this.descendants(rec.info.id)
        .flatMap((record) => record.info.shells ?? [])
        .filter((j) => j.background)
        .sort(byStart);
    }
    const shells = jobs.filter((j) => j.kind === 'shell' && j.background);
    const main = shells[0] ?? jobs.find((j) => j.kind === 'shell') ?? jobs[0];
    if (!main) return { count: 0 };
    // "Waiting for 2 shells": counts the background Bash (monitors only if there are none).
    const out: { label?: string; count: number; detail?: string } = { label: main.label, count: shells.length || jobs.length };
    if (main.command) out.detail = main.command;
    return out;
  }

  closeMain(id: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.status === 'offline') return;
    const now = this.now();
    const info = rec.info;
    info.status = 'offline';
    info.statusSince = now;
    delete info.waitingFor;
    // The shells die with the session.
    delete info.shells;
    delete rec.shellWait;
    rec.removeAt = now + OFFLINE_GRACE_MS;
    // Subagents still present leave with it.
    for (const sub of this.descendants(id)) {
      delete sub.info.shells;
      if (sub.info.status !== 'done') {
        sub.info.status = 'done';
        sub.info.statusSince = now;
      }
      sub.removeAt = Math.min(sub.removeAt ?? Infinity, rec.removeAt);
    }
    this.notice('leave', id, 'info', tr('🚪 {0} encerrou a sessão', [info.name]), info.roomId);
    this.markDirty();
  }

  // ---------------------------------------------------------------- subagents

  addSub(input: SubInput): boolean {
    const parent = this.agents.get(input.parentId);
    if (!parent) return false;
    const now = this.now();
    const existing = this.agents.get(input.id);
    if (existing) {
      this.reactivateSub(input.id);
      return true;
    }
    const taken = this.takenNames();
    // With a type, the character is called by the type ("code-reviewer" → "Code Reviewer"), and two of the same type at the
    // same time become "Code Reviewer" and "Code Reviewer 2". Without a type, the draw continues.
    const typed = input.subagentType ? nameFromType(input.subagentType) : null;
    const person = typed ? { name: uniqueName(typed.name, taken), look: typed.look } : this.deps.names.assign(input.id, taken);
    const info: AgentInfo = {
      id: input.id,
      kind: 'sub',
      parentId: input.parentId,
      roomId: parent.info.roomId,
      name: person.name,
      look: person.look,
      role: input.role,
      sessionId: input.sessionId,
      account: input.account ?? parent.info.account,
      status: input.idle ? 'idle' : 'working',
      recent: [],
      tasks: [],
      startedAt: input.startedAt,
      lastEventAt: input.startedAt,
      statusSince: now,
      stats: zeroStats(),
      seed: hash32(input.id),
    };
    const provider = input.provider ?? parent.info.provider;
    if (provider && provider !== 'claude') info.provider = provider;
    if (input.title) info.title = input.title;
    if (input.background) info.background = true;
    this.agents.set(input.id, { info, history: [], turnStart: now });
    this.markDirty();
    return true;
  }

  completeSub(id: string, opts: { notify?: boolean } = {}): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.kind !== 'sub' || rec.info.status === 'done' || rec.info.status === 'offline') return;
    const now = this.now();
    const info = rec.info;
    info.status = 'done';
    info.statusSince = now;
    delete info.shells;
    rec.removeAt = now + DONE_GRACE_MS;
    if (!this.booting && info.activity?.kind !== 'done') {
      const act: Activity = {
        id: `${id}#done:${++this.seq}`,
        at: now,
        ...SPECIAL.turnDone(now - info.startedAt),
        durationMs: now - info.startedAt,
      };
      this.addActivity(id, act, true);
      rec.synthDone = { id: act.id, at: now };
    }
    if (opts.notify !== false) {
      const parent = info.parentId ? this.agents.get(info.parentId)?.info : undefined;
      const what = info.title ? `“${info.title}”` : tr('o trabalho');
      this.notice(
        'deliver',
        id,
        'success',
        tr('📦 {0} entregou {1} para {2}', [info.name, what, parent?.name ?? tr('o agente principal')]),
        info.roomId,
      );
    }
    this.markDirty();
  }

  /** A finished subagent started writing again (e.g. got a new message): back to work. */
  reactivateSub(id: string): void {
    const rec = this.agents.get(id);
    if (!rec || rec.info.kind !== 'sub' || rec.info.status !== 'done') return;
    const parent = rec.info.parentId ? this.agents.get(rec.info.parentId) : undefined;
    if (!parent || parent.info.status === 'offline') return;
    rec.info.status = 'working';
    rec.info.statusSince = this.now();
    delete rec.removeAt;
    delete rec.synthDone;
    this.markDirty();
  }

  isSubDone(id: string): boolean {
    const status = this.agents.get(id)?.info.status;
    return status === 'done' || status === 'offline';
  }

  // ---------------------------------------------------------------- transcript data

  applyTranscript(id: string, summary: TranscriptSummary): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    let changed = false;
    const set = <K extends keyof AgentInfo>(key: K, value: AgentInfo[K] | undefined) => {
      if (JSON.stringify(info[key]) === JSON.stringify(value)) return;
      if (value === undefined) delete info[key];
      else info[key] = value;
      changed = true;
    };
    if (info.kind === 'main') {
      set('title', summary.title);
      if (changed && this.deps.roomTitles) this.recomputeRoomNames();
    }
    set(
      'tasks',
      summary.tasks.map((task) => ({ ...task })),
    );
    set('reply', summary.reply ? { ...summary.reply, options: summary.reply.options.map((option) => ({ ...option })) } : undefined);
    set('stats', { ...summary.stats });
    set('model', summary.model);
    set('gitBranch', summary.gitBranch);
    set('permissionMode', summary.permissionMode);
    if (info.kind === 'sub' && summary.firstAt !== undefined && summary.firstAt < info.startedAt) {
      info.startedAt = summary.firstAt;
      changed = true;
    }
    if (summary.lastAt !== undefined && summary.lastAt > info.lastEventAt) {
      info.lastEventAt = summary.lastAt;
      changed = true;
    }
    if (changed) this.markDirty();
  }

  /**
   * Records an activity. `feed: false` = history only (e.g. re-reading the end of an old transcript when a resumed session
   * opens — it is not news for the live feed). `replace`: swaps in place the one with the same id that is already there
   * (without it, the first one stays).
   */
  addActivity(id: string, activity: Activity, current: boolean, opts: { feed?: boolean; filler?: boolean; replace?: boolean } = {}): void {
    const rec = this.agents.get(id);
    if (!rec) return;
    const info = rec.info;
    // "Done" coming from the transcript replaces the one we synthesized from the status change.
    if (activity.kind === 'done' && rec.synthDone && activity.at - rec.synthDone.at < 60_000) {
      const synthId = rec.synthDone.id;
      const replaced: Activity = { ...activity, id: synthId };
      const swap = (list: Activity[]) => list.map((entry) => (entry.id === synthId ? replaced : entry));
      info.recent = swap(info.recent);
      rec.history = swap(rec.history);
      // Subagent delivered: the final answer (read after the synthesized "Done") is the current activity; the bubble goes back to "Done".
      if (info.activity?.id === synthId || (current && info.status === 'done')) info.activity = replaced;
      // Codex: the synthesized feed item also starts showing the one from the rollout (Claude stays as it always was).
      if (info.provider === 'codex') this.updateFeed(synthId, replaced);
      delete rec.synthDone;
      this.markDirty();
      return;
    }
    // Re-reading a rewritten transcript: does not duplicate what is already in the history.
    const old = info.recent.find((entry) => entry.id === activity.id);
    if (old) {
      if (!opts.replace) return;
      // The same call described better (Codex: the parsed_cmd of the finished command): in place, with the earlier time and no new feed item.
      const replaced: Activity = { ...activity, at: old.at };
      const swap = (list: Activity[]) => list.map((entry) => (entry.id === replaced.id ? replaced : entry));
      info.recent = swap(info.recent);
      rec.history = swap(rec.history);
      if (info.activity?.id === replaced.id) info.activity = replaced;
      this.markDirty();
      return;
    }
    // Subagent delivered ('done' only exists in it): what arrives until it returns belongs to the same turn, and the synthesized one counts.
    if (activity.kind !== 'done' && info.status !== 'done') delete rec.synthDone;
    info.recent = [...info.recent, activity].slice(-RECENT_LIMIT);
    rec.history.push(activity);
    if (rec.history.length > HISTORY_LIMIT) rec.history.splice(0, rec.history.length - HISTORY_LIMIT);
    if (current || !info.activity) info.activity = activity;
    if (activity.at > info.lastEventAt) info.lastEventAt = activity.at;
    // A new instruction starts a turn (basis of "Finished in X").
    if (activity.kind === 'prompt') rec.turnStart = activity.at;
    // `filler` (only fills the character's bubble) never goes to the feed.
    if (!opts.filler) {
      const item: FeedItem = {
        id: activity.id,
        agentId: id,
        roomId: info.roomId,
        agentName: info.name,
        roomName: this.roomName(info.roomId),
        account: info.account,
        activity,
      };
      if (this.booting) this.bootFeed.push(item);
      else if (opts.feed !== false) this.pushFeed([item]);
    }
    this.markDirty();
  }

  /**
   * Activities older than the window read at boot (from the start of the transcript, read in the background): they go only
   * into the long history (GET /api/agents/:id), with no feed and without changing the current activity.
   */
  mergeHistory(id: string, older: readonly Activity[]): void {
    const rec = this.agents.get(id);
    if (!rec || !older.length) return;
    const seen = new Set(rec.history.map((entry) => entry.id));
    const add = older.filter((entry) => !seen.has(entry.id));
    if (!add.length) return;
    rec.history = [...add, ...rec.history].sort((first, second) => first.at - second.at).slice(-HISTORY_LIMIT);
  }

  // ---------------------------------------------------------------- permission requests (server/permissions)

  /**
   * Permission request notice (or AskUserQuestion question) coming from the hook; it uses the dedupe of "needs you"
   * (the same request, another path).
   */
  noticePermission(id: string, what: string, kind: 'permission' | 'question' = 'permission'): void {
    const info = this.agents.get(id)?.info;
    if (!info) return;
    const room = this.roomName(info.roomId);
    const text =
      kind === 'question'
        ? tr('❓ {0} tem uma pergunta em {1}: {2}', [info.name, room, what])
        : tr('🔐 {0} pede permissão em {1}: {2}', [info.name, room, what]);
    this.notice('wait', id, 'alert', text, info.roomId);
    this.markDirty();
  }

  /** Decision for a fake request of the demo. true = the request was the demo's (and it was answered). */
  decideDemoPermission(requestId: string, decision: PermissionDecision): boolean {
    if (!this.demo) return false;
    const now = this.now();
    if (!this.demo.decidePermission(requestId, decision, now)) return false;
    this.demoSnap = this.demo.snapshot(now);
    this.markDirty();
    return true;
  }

  /** Fake request of the demo (it already comes complete in the snapshot). */
  demoPermission(requestId: string): PermissionRequestInfo | undefined {
    return this.demoSnap?.agents.find((agent) => agent.permission?.id === requestId)?.permission;
  }

  // ---------------------------------------------------------------- messages through the office (server/messages)

  /** Fake agent of the demo (exists only in the snapshot), for the message registry. */
  demoAgent(id: string): AgentInfo | undefined {
    return this.demoSnap?.agents.find((agent) => agent.id === id);
  }

  /** Fake delivery of a message to a demo agent. false = it already left (or the demo was turned off). */
  deliverDemoMessage(agentId: string, text: string): boolean {
    if (!this.demo) return false;
    const now = this.now();
    if (!this.demo.receiveMessage(agentId, text, now)) return false;
    this.demoSnap = this.demo.snapshot(now);
    this.markDirty();
    return true;
  }

  // ---------------------------------------------------------------- demo

  setDemo(enabled: boolean): void {
    if (enabled === this.isDemo()) return;
    const now = this.now();
    if (enabled) {
      this.demo = new DemoSimulator({ idPrefix: 'demo:' }, now);
      this.demoSnap = this.demo.snapshot(now);
    } else {
      this.demo = null;
      this.demoSnap = null;
    }
    this.recomputeRoomNames();
    this.markDirty();
  }

  // ---------------------------------------------------------------- project character (editor)

  /** Picks the name and look of the main agent `id` and saves them as the character of its room. */
  setCharacter(id: string, input: CharacterInput): CharacterResult {
    const rec = this.editable(id);
    if (!rec) return { result: 'not-found' };
    const info = rec.info;
    // Who is leaving counts here: when reopened within the grace period, it comes back with its name.
    const conflict = this.nameConflict(input.name, id, info.roomId, true);
    if (conflict) return { result: 'conflict', message: conflict };
    const before = info.name;
    const parts = Object.keys(input.parts).length ? { ...input.parts } : undefined;
    // Another main agent of the room that had the character keeps the current name, now saved as its session's one: after a restart,
    // each session gets back who it was, and not the character this one saved.
    for (const record of this.agents.values()) {
      const other = record.info;
      if (other.id === id || other.kind !== 'main' || other.roomId !== info.roomId || !other.custom) continue;
      this.deps.names.remember(other.sessionId, { name: other.name, look: other.look }, { seed: other.seed, parts: other.parts });
      delete other.custom;
    }
    this.deps.names.setCharacter(info.roomId, {
      name: input.name,
      look: info.look,
      seed: input.seed,
      ...(parts ? { parts } : {}),
      owner: info.sessionId,
    });
    // The character is also kept in the session: if another agent of the room saves later, this one does not lose its look.
    this.deps.names.remember(info.sessionId, { name: input.name, look: info.look }, { seed: input.seed, parts });
    info.name = input.name;
    info.seed = input.seed;
    if (parts) info.parts = parts;
    else delete info.parts;
    info.custom = true;
    const room = this.roomName(info.roomId);
    const text =
      before === input.name
        ? tr('✏️ {0} mudou de visual em {1}', [input.name, room])
        : tr('✏️ {0} agora é {1} em {2}', [before, input.name, room]);
    this.notice('character', id, 'info', text, info.roomId, { dedupeMs: 0 });
    this.markDirty();
    return { result: 'ok' };
  }

  /**
   * "Back to the draw": the agent returns to the session's name and to the id's seed; the room only loses the character if
   * it belongs to this session (what another session of the room saved later stays with it).
   */
  resetCharacter(id: string): 'ok' | 'not-found' {
    const rec = this.editable(id);
    if (!rec) return 'not-found';
    const info = rec.info;
    const owner = this.deps.names.character(info.roomId)?.owner;
    if (owner === undefined || owner === info.sessionId) this.deps.names.clearCharacter(info.roomId);
    if (info.custom) {
      // The saved character also stayed in the session: forget it, so the draw works again.
      this.deps.names.forget(info.sessionId);
      const person = this.deps.names.assign(info.sessionId, this.takenNames(id));
      info.name = person.name;
      info.look = person.look;
      info.seed = hash32(id);
      this.deps.names.setAppearance(info.sessionId, { seed: info.seed });
      delete info.parts;
      delete info.custom;
    }
    this.markDirty();
    return 'ok';
  }

  /** Real and present main agent (not a subagent, not demo, not leaving). */
  private editable(id: string): AgentRecord | undefined {
    const rec = this.agents.get(id);
    return rec && rec.info.kind === 'main' && rec.removeAt === undefined ? rec : undefined;
  }

  /**
   * Character chosen for the room, if its name is free; whoever receives it becomes the owner. Whoever is leaving does not
   * count: it is usually the same session reopened (new pid) within the grace period. A session that is not the owner and
   * already has a saved name keeps its own: after a restart, arrival order does not swap identities nor change a session's
   * character in the middle of it.
   */
  private roomCharacter(roomId: string, id: string, sessionId: string): StoredCharacter | undefined {
    const stored = this.deps.names.character(roomId);
    if (!stored) return undefined;
    if (stored.owner !== undefined && stored.owner !== sessionId && this.deps.names.get(sessionId)) return undefined;
    if (this.nameConflict(stored.name, id, roomId)) return undefined;
    this.deps.names.claimCharacter(roomId, sessionId);
    return stored;
  }

  /**
   * Why `name` cannot be the character of `id` in room `roomId` (undefined = it can). Whoever is leaving only counts with
   * `leaving`: on arrival it is usually the same session reopened; in the editor, it is someone who may come back with that name.
   */
  private nameConflict(name: string, id: string, roomId: string, leaving = false): string | undefined {
    const key = nameKey(name);
    for (const record of this.agents.values()) {
      if (record.info.id === id || (record.removeAt !== undefined && !leaving) || nameKey(record.info.name) !== key) continue;
      return tr('{0} já está no escritório em {1}', [record.info.name, this.roomName(record.info.roomId)]);
    }
    for (const agent of this.demoSnap?.agents ?? []) {
      if (nameKey(agent.name) === key) return tr('{0} já está no escritório em {1}', [agent.name, this.roomName(agent.roomId)]);
    }
    for (const [reservedName, reservedRoom] of this.deps.names.reservedNames(roomId)) {
      if (nameKey(reservedName) === key) return tr('{0} já é o personagem de {1}', [reservedName, this.roomName(reservedRoom)]);
    }
    return undefined;
  }

  // ---------------------------------------------------------------- clock

  /** Advances the demo and removes those who already served the grace period. Call about every 250 ms. */
  tick(): void {
    const now = this.now();
    if (this.demo) {
      const result = this.demo.tick(now);
      if (result.changed) {
        this.demoSnap = this.demo.snapshot(now);
        this.recomputeRoomNames();
        this.dirty = true;
      }
      if (result.feed.length) this.pushFeed(result.feed);
      this.pendingNotices.push(...result.notices);
      if (result.changed || result.feed.length || result.notices.length) this.markDirty();
    }
    let removed = false;
    for (const [id, rec] of this.agents) {
      if (rec.removeAt !== undefined && now >= rec.removeAt) {
        this.agents.delete(id);
        removed = true;
      }
    }
    // party over / alarm expired: the snapshot goes out without the effect
    if (this.effects.prune(now)) this.markDirty();
    if (removed) {
      this.dropEmptyRooms();
      this.markDirty();
    }
  }

  /** Closes a revision: returns the snapshot (new, if anything changed), the feed and the pending notices. */
  commit(): CommitResult {
    const feed = this.pendingFeed;
    const notices = this.pendingNotices;
    this.pendingFeed = [];
    this.pendingNotices = [];
    if (!this.dirty && this.last) return { snapshot: this.last, changed: false, feed, notices };
    this.rev++;
    this.dirty = false;
    this.last = this.build();
    return { snapshot: this.last, changed: true, feed, notices };
  }

  // ---------------------------------------------------------------- internals

  private build(): OfficeSnapshot {
    const now = this.now();
    const entries = new Map(this.rooms);
    for (const demoRoom of this.demoSnap?.rooms ?? []) entries.set(demoRoom.id, { path: demoRoom.path, createdAt: demoRoom.createdAt });
    this.slots.sync(entries.keys(), now);
    const rooms: RoomInfo[] = [...entries]
      .map(([id, room]) => ({
        id,
        name: this.roomName(id),
        path: room.path,
        slot: this.slots.slotOf(id) ?? 0,
        seed: hash32(id),
        createdAt: room.createdAt,
      }))
      .sort((first, second) => first.slot - second.slot);
    // party/alarm (GitHub events): from the real rooms or from the demo
    for (const room of rooms) {
      const effect = this.effects.get(room.id, now) ?? this.demoSnap?.rooms.find((demoRoom) => demoRoom.id === room.id)?.effect;
      if (effect) room.effect = { ...effect };
    }
    const perms = this.deps.permissions?.();
    const real = [...this.agents.values()].map((record) => applyPermission(cloneAgent(record.info), perms?.get(record.info.id)));
    const reach = this.deps.messages?.();
    // Messages through the office: main agents present whose session has the plugin connected. In the demo the simulator decides;
    // with the feature turned off, nobody receives.
    for (const agent of real)
      if (reach?.has(agent.id) && agent.kind === 'main' && agent.status !== 'offline' && agent.status !== 'done') agent.canMessage = true;
    const demoAgents = (this.demoSnap?.agents ?? []).map((agent) => {
      if (reach || !agent.canMessage) return agent;
      const { canMessage: _off, ...rest } = agent;
      return rest;
    });
    const trim = (agent: AgentInfo): AgentInfo =>
      agent.recent.length > SNAPSHOT_RECENT ? { ...agent, recent: agent.recent.slice(-SNAPSHOT_RECENT) } : agent;
    const sessions = new Map<string, number>();
    for (const agent of real)
      if (agent.kind === 'main' && agent.status !== 'offline') sessions.set(agent.account, (sessions.get(agent.account) ?? 0) + 1);
    const ptys = this.deps.ptys?.();
    return {
      rev: this.rev,
      serverTime: now,
      rooms,
      agents: [...real, ...demoAgents].map(trim),
      accounts: [...this.deps.accounts(sessions), ...(this.demoSnap?.accounts ?? [])],
      ...(ptys ? { ptys: ptys.list } : {}),
      ...(this.deps.engines ? { engines: this.deps.engines() } : {}),
      meta: {
        demo: this.isDemo(),
        sources: this.deps.sources(),
        startedAt: this.deps.startedAt,
        version: this.deps.version,
        build: this.deps.build?.(),
        terminal: this.deps.terminal === true,
        messages: this.deps.messages !== undefined,
        ...(this.deps.files ? { files: true } : {}),
        ...(ptys ? { pty: ptys.status } : {}),
      },
    };
  }

  /**
   * Names the draw cannot give: those of whoever is in the office (except `exceptId` and the main agents of the session
   * `exceptSession`) and the ones chosen for the rooms.
   */
  private takenNames(exceptId?: string, exceptSession?: string): Set<string> {
    const used = new NameSet();
    for (const record of this.agents.values()) {
      if (record.info.id === exceptId || (exceptSession && record.info.kind === 'main' && record.info.sessionId === exceptSession))
        continue;
      used.add(record.info.name);
    }
    for (const agent of this.demoSnap?.agents ?? []) used.add(agent.name);
    // A room's character is not "taken" for the session that owns it (e.g. the session that saved it in a worktree and came back to
    // the main folder): without this, it would lose its own name on restart.
    for (const reservedName of this.deps.names.reservedNames(undefined, exceptSession).keys()) used.add(reservedName);
    return used;
  }

  private descendants(id: string): AgentRecord[] {
    const out: AgentRecord[] = [];
    const queue = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const rec of this.agents.values()) {
        if (rec.info.parentId === cur) {
          out.push(rec);
          queue.push(rec.info.id);
        }
      }
    }
    return out;
  }

  /** Removes the rooms with nobody (not even in the grace period). */
  private dropEmptyRooms(): void {
    const occupied = new Set([...this.agents.values()].map((record) => record.info.roomId));
    for (const id of [...this.rooms.keys()]) if (!occupied.has(id)) this.rooms.delete(id);
    this.recomputeRoomNames();
  }

  private ensureRoom(roomId: string, now: number): void {
    if (this.rooms.has(roomId)) return;
    this.rooms.set(roomId, { path: roomId, createdAt: now });
    this.recomputeRoomNames();
    this.notice('room', roomId, 'info', tr('🏗️ Nova sala: {0}', [this.roomName(roomId)]), roomId);
  }

  private recomputeRoomNames(): void {
    const paths = new Map([...this.rooms].map(([id, room]) => [id, room.path]));
    for (const demoRoom of this.demoSnap?.rooms ?? []) paths.set(demoRoom.id, demoRoom.path);
    this.roomNames = roomDisplayNames(paths);
    for (const [id, path] of paths) {
      const alias = this.deps.roomAlias?.(path) ?? (this.deps.roomTitles ? this.sessionRoomTitle(id) : undefined);
      if (alias) this.roomNames.set(id, alias);
    }
  }

  /** Title of the room's main agent session (the first to arrive, if there are several), in place of the folder's name. */
  private sessionRoomTitle(roomId: string): string | undefined {
    for (const { info } of this.agents.values()) {
      if (info.roomId !== roomId || info.kind !== 'main' || !info.title) continue;
      const title = info.title.replace(/\s+/g, ' ').trim();
      return title.length > ROOM_NAME_MAX ? `${title.slice(0, ROOM_NAME_MAX - 1)}…` : title || undefined;
    }
    return undefined;
  }

  /** A room name changed (rename): recomputes and transmits. */
  refreshRoomNames(): void {
    this.recomputeRoomNames();
    this.markDirty();
  }

  private pushFeed(items: FeedItem[]): void {
    this.pendingFeed.push(...items);
    this.feed.push(...items);
    if (this.feed.length > FEED_LIMIT) this.feed.splice(0, this.feed.length - FEED_LIMIT);
  }

  /**
   * Swaps in place the activity of the feed item of id `id`. Not yet sent, it goes out already swapped; already sent, it goes out
   * again with the same id, which the client treats as an update.
   */
  private updateFeed(id: string, activity: Activity): void {
    const i = this.feed.findIndex((entry) => entry.id === id);
    if (i < 0) return;
    const item: FeedItem = { ...this.feed[i], activity };
    this.feed[i] = item;
    const pendingIndex = this.pendingFeed.findIndex((entry) => entry.id === id);
    if (pendingIndex >= 0) this.pendingFeed[pendingIndex] = item;
    else this.pendingFeed.push(item);
  }

  private notice(
    kind: NoticeKind,
    key: string,
    level: NoticeLevel,
    text: string,
    roomId?: string,
    opts: { dedupeKey?: string; dedupeMs?: number } = {},
  ): void {
    if (this.booting) return;
    const now = this.now();
    const k = opts.dedupeKey ?? `${key}|${kind}`;
    const dedupeWindowMs = opts.dedupeMs ?? NOTICE_DEDUPE_MS;
    const last = this.noticeAt.get(k);
    if (last !== undefined && now - last < dedupeWindowMs) return;
    this.noticeAt.set(k, now);
    if (this.noticeAt.size > 2_000) {
      // Only forgets what is already past the longest window (the shell notice's).
      for (const [noticeKey, seenAt] of this.noticeAt)
        if (now - seenAt > Math.max(NOTICE_DEDUPE_MS, SHELL_NOTICE_DEDUPE_MS)) this.noticeAt.delete(noticeKey);
    }
    const entry: Notice = { id: `n-${now.toString(36)}-${++this.seq}`, level, text, at: now };
    if (kind !== 'room') entry.agentId = key;
    if (roomId) entry.roomId = roomId;
    this.pendingNotices.push(entry);
  }
}
