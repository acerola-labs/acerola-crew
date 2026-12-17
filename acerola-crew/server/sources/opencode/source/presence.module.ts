// Presence of OpenCode sessions in the office: which ones are in, as main or as subagent, and when they leave.
import type { AgentStats } from '../../../../shared/types.type';
import { tr } from '../../../../shared/i18n.module';
import type { Office } from '../../../model/office.module';
import { MAX_DEPTH } from './timing.config';
import type { OpenCodeSessionInfo } from '../client.module';
import type { Track } from './track.type';
import { threadOf } from './values.util';

const MAIN_ROLE = tr('Agente principal (OpenCode)');
const SUB_ROLE = tr('Subagente (OpenCode)');

function zeroStats(): AgentStats {
  return { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 };
}

/** What the presence needs from the source. */
export interface PresenceDeps {
  office: Office;
  accountId: string;
  now: () => number;
  /** Idle for longer than this, a main session leaves. */
  recentMs: number;
}

/** The known sessions and the rules that put them in the office or take them out. */
export class OpenCodePresence {
  readonly tracks = new Map<string, Track>();

  constructor(private readonly deps: PresenceDeps) {}

  /** Main sessions that are in the office now. */
  mainCount(): number {
    let sessions = 0;
    for (const track of this.tracks.values()) if (track.inOffice && track.ownerKey === undefined) sessions++;
    return sessions;
  }

  /** Boot: the listed sessions become the known ones; what the server no longer returns (deleted, or aged out) leaves. */
  applySnapshot(active: Set<string>, sessions: OpenCodeSessionInfo[]): void {
    const now = this.deps.now();
    const seen = new Set<string>();
    for (const session of sessions) {
      if (session.time?.archived) continue;
      const timestamp = session.time?.updated ?? session.time?.created ?? now;
      const running = active.has(session.id);
      if (!running && now - timestamp >= this.deps.recentMs) continue;
      seen.add(session.id);
      this.upsert(session, running, timestamp);
    }
    for (const id of [...this.tracks.keys()]) if (!seen.has(id)) this.forget(id);
    this.reconcileAll();
  }

  /** Creates or updates the session record (without touching the office). */
  upsert(session: OpenCodeSessionInfo, running: boolean, timestamp: number): Track {
    let track = this.tracks.get(session.id);
    if (!track) {
      track = {
        id: session.id,
        key: `${this.deps.accountId}:${session.id}`,
        directory: '',
        createdAt: session.time?.created ?? timestamp,
        lastAt: timestamp,
        running,
        inOffice: false,
        stats: zeroStats(),
        calls: new Map(),
      };
      this.tracks.set(session.id, track);
    }
    track.directory = session.location?.directory || track.directory;
    track.parentID = session.parentID || undefined;
    track.thread = threadOf(session.metadata);
    track.title = session.title || undefined;
    track.model = session.model?.id || track.model;
    track.createdAt = session.time?.created ?? track.createdAt;
    track.lastAt = Math.max(track.lastAt, timestamp);
    track.running = running;
    return track;
  }

  reconcileAll(): void {
    for (const track of [...this.tracks.values()]) this.reconcile(track);
  }

  /** Main sessions that are running get their "working" activity filled in. */
  fillWorking(): void {
    for (const track of this.tracks.values())
      if (track.inOffice && track.ownerKey === undefined && track.running) this.deps.office.fillWorkingActivity(track.key);
  }

  /**
   * Puts the session in the office, or takes it out, according to presence: main while it is open (running or recent);
   * subagent while it runs, under its owner. Idempotent.
   */
  reconcile(track: Track, depth = 0): void {
    const office = this.deps.office;
    if (track.inOffice && !office.has(track.key)) {
      track.inOffice = false;
      track.ownerKey = undefined;
    }
    const present = track.running || this.deps.now() - track.lastAt < this.deps.recentMs;
    if (track.inOffice) {
      if (!this.keeps(track, present)) return this.leave(track);
    } else if (!this.admits(track, present, depth)) return;
    this.sync(track);
  }

  private keeps(track: Track, present: boolean): boolean {
    return track.ownerKey === undefined ? present : track.running && this.deps.office.has(track.ownerKey);
  }

  /** Whether a session that is not in the office enters now (and enters it). */
  private admits(track: Track, present: boolean, depth: number): boolean {
    const owner = this.ownerFor(track, depth);
    // A subagent whose parent is not in the office waits for the parent (the parent enters first, in the sweep or on the next event).
    if (track.parentID && owner === undefined) return false;
    if (owner !== undefined ? !track.running : !present) return false;
    return this.enter(track, owner);
  }

  /** Owner key: the parent session (entering first, if needed) or the Claude Code agent with the metadata id. */
  private ownerFor(track: Track, depth: number): string | undefined {
    if (track.parentID) {
      const parent = this.tracks.get(track.parentID);
      if (!parent || parent === track || depth >= MAX_DEPTH) return undefined;
      if (!parent.inOffice) this.reconcile(parent, depth + 1);
      return parent.inOffice ? parent.key : undefined;
    }
    return this.claudeKeyOf(track.thread);
  }

  /** Main of Claude Code (not OpenCode nor Codex) with this session id, if it is in the office. */
  private claudeKeyOf(thread: string | undefined): string | undefined {
    if (!thread) return undefined;
    return this.deps.office
      .list()
      .find(
        (agent) =>
          agent.kind === 'main' && (agent.provider ?? 'claude') === 'claude' && agent.sessionId === thread && agent.status !== 'offline',
      )?.id;
  }

  private enter(track: Track, owner: string | undefined): boolean {
    // A record of another kind with this id (e.g. a subagent already delivered, still in its owner's grace period) does not become main, nor the
    // reverse: addMain over an existing record only removes the removeAt and leaves the subagent orphaned. The next sweep tries again.
    const existing = this.deps.office.get(track.key);
    if (existing && existing.kind !== (owner === undefined ? 'main' : 'sub')) return false;
    if (!(owner === undefined ? this.addMain(track) : this.addSub(track, owner))) return false;
    track.inOffice = true;
    track.ownerKey = owner;
    return true;
  }

  private addMain(track: Track): boolean {
    if (!track.directory) return false;
    this.deps.office.addMain({
      id: track.key,
      provider: 'opencode',
      account: this.deps.accountId,
      sessionId: track.id,
      cwd: track.directory,
      role: MAIN_ROLE,
      startedAt: track.createdAt,
      status: track.running ? 'working' : 'idle',
    });
    return true;
  }

  private addSub(track: Track, owner: string): boolean {
    return this.deps.office.addSub({
      id: track.key,
      parentId: owner,
      sessionId: track.id,
      role: SUB_ROLE,
      ...(track.title ? { title: track.title } : {}),
      background: false,
      startedAt: track.createdAt,
      provider: 'opencode',
      account: this.deps.accountId,
    });
  }

  /** Session state in the office: status, what it does now (tool ticket, thinking) and the numbers. */
  private sync(track: Track): void {
    const office = this.deps.office;
    if (track.ownerKey !== undefined && track.running) office.reactivateSub(track.key);
    office.setStatus(track.key, track.running ? 'working' : 'idle');
    if (track.running) office.fillWorkingActivity(track.key);
    this.push(track);
  }

  private leave(track: Track): void {
    if (!track.inOffice) return;
    if (track.ownerKey !== undefined) this.deps.office.completeSub(track.key);
    else this.deps.office.closeMain(track.key);
    track.inOffice = false;
    track.ownerKey = undefined;
  }

  /** The session no longer exists: it leaves and is forgotten. */
  forget(sid: string): void {
    const track = this.tracks.get(sid);
    if (!track) return;
    this.leave(track);
    this.tracks.delete(sid);
  }

  /** Server went down for good: the agents leave (subagents deliver, as in the other sources when they disappear). */
  dropAll(): void {
    const all = [...this.tracks.values()];
    for (const track of all.filter((x) => x.ownerKey !== undefined)) this.leave(track);
    for (const track of all) this.leave(track);
    this.tracks.clear();
  }

  /** Title, model and numbers of the session (the same channel the transcript uses in Claude Code and Codex). */
  push(track: Track): void {
    this.deps.office.applyTranscript(track.key, { title: track.title, tasks: [], stats: { ...track.stats }, model: track.model });
  }
}
