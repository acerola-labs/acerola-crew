// Office model: agents (real and demo), rooms, feed and notices.
// The source observers (sources/watcher.ts) call the mutation methods; the SSE hub
// calls commit() (throttled) to get the new snapshot, the feed and the pending notices.
// Each area lives in its own module under office/ (main agents, subagents, status, activities, shells, characters, demo,
// events, snapshot) and works on the shared OfficeState; this class is the door the rest of the server uses.
import type {
  Activity,
  AgentDetail,
  AgentInfo,
  AgentStatus,
  FeedItem,
  PermissionDecision,
  PermissionRequestInfo,
  ShellJob,
} from '../../shared/types.type';
import type { ShellOutcome } from '../../shared/activity/activity.module';
import type { DemoSimulator } from '../../shared/demo/simulator/simulator.module';
import type { GitHubEvent } from '../../shared/github.module';
import * as activities from './office/activities.module';
import * as boot from './office/boot.module';
import * as character from './office/character.module';
import * as demo from './office/demo.module';
import * as events from './office/events.module';
import * as mainAgents from './office/main-agents.module';
import * as shells from './office/shells.module';
import * as snapshot from './office/snapshot.module';
import { OfficeState } from './office/state.module';
import * as status from './office/status.module';
import * as subagents from './office/subagents.module';
import { cloneAgent } from './office/agent.util';
import type {
  CharacterInput,
  CharacterResult,
  CommitResult,
  MainInput,
  OfficeDeps,
  ShellDoneInput,
  SubInput,
  TranscriptSummary,
} from './office/types.type';

export {
  DONE_GRACE_MS,
  GITHUB_LIVE_MS,
  NOTICE_DEDUPE_MS,
  OFFLINE_GRACE_MS,
  SHELL_NOTICE_DEDUPE_MS,
  SLOT_COOLDOWN_MS,
  SNAPSHOT_RECENT,
} from './office/limits.data';
export type {
  CharacterInput,
  CharacterResult,
  CommitResult,
  MainInput,
  OfficeDeps,
  ShellDoneInput,
  SubInput,
  TranscriptSummary,
} from './office/types.type';

/** The office model: holds the agents, rooms, feed and notices, and builds the snapshot the client draws. */
export class Office {
  private readonly state: OfficeState;

  constructor(deps: OfficeDeps) {
    this.state = new OfficeState(deps);
  }

  /** The demo simulator, which tests reach as `office.demo` to force a request (kept from before the office was split). */
  get demo(): DemoSimulator | null {
    return this.state.demo;
  }

  /** Called (synchronously) whenever something changes; the hub decides when to call commit(). */
  onChange(callback: () => void): () => void {
    return this.state.onChange(callback);
  }

  markDirty(): void {
    this.state.markDirty();
  }

  beginBoot(): void {
    boot.beginBoot(this.state);
  }

  endBoot(): void {
    boot.endBoot(this.state);
  }

  /** Some source is still booting now. */
  isBooting(): boolean {
    return this.state.booting;
  }

  has(id: string): boolean {
    return this.state.agents.has(id);
  }

  get(id: string): AgentInfo | undefined {
    return this.state.agents.get(id)?.info;
  }

  /** Present real agents (including during the grace period). */
  list(): AgentInfo[] {
    return [...this.state.agents.values()].map((record) => record.info);
  }

  /** Folder of the room's project (original cwd, not normalized). */
  roomPath(roomId: string): string | undefined {
    return this.state.rooms.get(roomId)?.path;
  }

  roomName(roomId: string): string {
    return this.state.roomName(roomId);
  }

  detail(id: string): AgentDetail | undefined {
    const rec = this.state.agents.get(id);
    if (rec) return { agent: cloneAgent(rec.info), history: rec.history.slice() };
    const demoAgent = this.state.demoSnap?.agents.find((agent) => agent.id === id);
    return demoAgent ? { agent: cloneAgent(demoAgent), history: demoAgent.recent.slice() } : undefined;
  }

  recentFeed(count: number): FeedItem[] {
    return this.state.feed.slice(-count);
  }

  isDemo(): boolean {
    return this.state.demo !== null;
  }

  addMain(input: MainInput): void {
    mainAgents.addMain(this.state, input);
  }

  /**
   * The session changed folder (went into a worktree, for example): the main agent and its subagents go to the room of
   * the new cwd, and the old room goes away if it was left empty.
   */
  moveMain(id: string, cwd: string): void {
    mainAgents.moveMain(this.state, id, cwd);
  }

  /** Same process, new session (/clear, /resume): the character stays, tasks and numbers reset. */
  switchSession(id: string, sessionId: string): void {
    mainAgents.switchSession(this.state, id, sessionId);
  }

  setStatus(id: string, newStatus: AgentStatus, waitingFor?: string): void {
    status.setStatus(this.state, id, newStatus, waitingFor);
  }

  /**
   * Busy, but the transcript has said nothing new for a while (the last activity is the end of the previous turn, e.g.
   * waiting for background subagents): shows something coherent with "working".
   */
  fillWorkingActivity(id: string): void {
    activities.fillWorkingActivity(this.state, id);
  }

  closeMain(id: string): void {
    mainAgents.closeMain(this.state, id);
  }

  /** Shells the agent is waiting for (empty list = none; the field disappears from the snapshot). */
  setShells(id: string, jobs: readonly ShellJob[]): void {
    shells.setShells(this.state, id, jobs);
  }

  /** Status 'shell': the bubble shows "Waiting for the shell: <label>" — never the "Done in …" of the end of the turn. */
  fillShellActivity(id: string): void {
    shells.fillShellActivity(this.state, id);
  }

  /**
   * A background shell finished: a 'ShellDone' activity (the world celebrates; `error` = failed/killed) and a success or
   * failure notice. `live: false` = re-reading the past (history only, no notice).
   */
  // quality-allow: positional signature, called by sources/shells.module.ts and the tests (outside this change); an object goes inside
  shellDone(
    id: string,
    job: ShellDoneInput,
    outcome: ShellOutcome,
    endedAt: number,
    opts: { live?: boolean; summary?: string } = {},
  ): void {
    shells.shellDone(this.state, { id, job, outcome, endedAt, ...opts });
  }

  /**
   * GitHub event seen in the transcript (PR opened/merged, push, CI, release): an activity in the history and, live, a
   * notice and an effect in the room (party or alarm).
   */
  githubEvent(id: string, event: GitHubEvent, opts: { key: string; at: number; live?: boolean }): void {
    events.githubEvent(this.state, id, event, opts);
  }

  addSub(input: SubInput): boolean {
    return subagents.addSub(this.state, input);
  }

  completeSub(id: string, opts: { notify?: boolean } = {}): void {
    subagents.completeSub(this.state, id, opts);
  }

  /** A finished subagent started writing again (e.g. got a new message): back to work. */
  reactivateSub(id: string): void {
    subagents.reactivateSub(this.state, id);
  }

  isSubDone(id: string): boolean {
    return subagents.isSubDone(this.state, id);
  }

  applyTranscript(id: string, summary: TranscriptSummary): void {
    activities.applyTranscript(this.state, id, summary);
  }

  /**
   * Records an activity. `feed: false` = history only (e.g. re-reading the end of an old transcript when a resumed session
   * opens — it is not news for the live feed). `replace`: swaps in place the one with the same id that is already there
   * (without it, the first one stays).
   */
  addActivity(id: string, activity: Activity, current: boolean, opts: { feed?: boolean; filler?: boolean; replace?: boolean } = {}): void {
    activities.addActivity(this.state, { id, activity, current, ...opts });
  }

  /** Activities older than the window read at boot: they go only into the long history, with no feed. */
  mergeHistory(id: string, older: readonly Activity[]): void {
    activities.mergeHistory(this.state, id, older);
  }

  /** Permission request notice (or AskUserQuestion question) coming from the hook. */
  noticePermission(id: string, what: string, kind: 'permission' | 'question' = 'permission'): void {
    events.noticePermission(this.state, id, what, kind);
  }

  /** Decision for a fake request of the demo. true = the request was the demo's (and it was answered). */
  decideDemoPermission(requestId: string, decision: PermissionDecision): boolean {
    return demo.decideDemoPermission(this.state, requestId, decision);
  }

  /** Fake request of the demo (it already comes complete in the snapshot). */
  demoPermission(requestId: string): PermissionRequestInfo | undefined {
    return demo.demoPermission(this.state, requestId);
  }

  /** Fake agent of the demo (exists only in the snapshot), for the message registry. */
  demoAgent(id: string): AgentInfo | undefined {
    return demo.demoAgent(this.state, id);
  }

  /** Fake delivery of a message to a demo agent. false = it already left (or the demo was turned off). */
  deliverDemoMessage(agentId: string, text: string): boolean {
    return demo.deliverDemoMessage(this.state, agentId, text);
  }

  setDemo(enabled: boolean): void {
    demo.setDemo(this.state, enabled);
  }

  /** Picks the name and look of the main agent `id` and saves them as the character of its room. */
  setCharacter(id: string, input: CharacterInput): CharacterResult {
    return character.setCharacter(this.state, id, input);
  }

  /** "Back to the draw": the agent returns to the session's name and to the id's seed. */
  resetCharacter(id: string): 'ok' | 'not-found' {
    return character.resetCharacter(this.state, id);
  }

  /** Advances the demo and removes those who already served the grace period. Call about every 250 ms. */
  tick(): void {
    snapshot.tick(this.state);
  }

  /** Closes a revision: returns the snapshot (new, if anything changed), the feed and the pending notices. */
  commit(): CommitResult {
    return snapshot.commit(this.state);
  }

  /** A room name changed (rename): recomputes and transmits. */
  refreshRoomNames(): void {
    this.state.recomputeRoomNames();
    this.state.markDirty();
  }
}
