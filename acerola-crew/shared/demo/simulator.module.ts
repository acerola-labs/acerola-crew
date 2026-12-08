// Office simulator for demonstration and development. Pure (no Node/DOM): runs on the server (CREW_DEMO=1) and in the
// browser (?mock=1).
//
// It generates fake sessions with realistic cycles: prompt -> work -> (permission or question, with a fake request to answer
// through the office) -> (subagents) -> (long foreground command) -> end of turn -> (waiting for a background shell) ->
// pause -> ... and closes sessions from time to time to exercise the arrival, leaving, "lights off" and room-vanishing
// animations.
//
// Part of the sessions are Codex ones (own account, gpt-*-codex models, usage read "from the Codex files", approval requests
// without "always allow" and messages that enter the session queue). The opening always has a room with Claude Code and
// Codex together. Who is Codex and its usage come from a separate draw (hash of the session id and `codexRng`), without
// extra calls on the main draw; even so, the office of each seed changed relative to the versions without Codex (the 2nd
// session changes room, and the Codex agents do not draw cost). It always holds: the same seed generates the same office.
// The opening Codex session and part of the others (by the hash of the id) are from the TUI linked to the daemon: its
// requests come through the parallel channel ('parallel', no deadline; whoever answers first wins); the others use the hook
// (25 s). That does not spend the draw either.
//
// The behavior lives in the simulator-*.module.ts files; this one is the public face (the `DemoSimulator` class).
import type { OfficeSnapshot, PermissionDecision } from '../types.type';
import { describeMessage } from '../messages.module';
import { hash32 } from '../hash.util';
import { CODEX_QUEUE_MIN_MS, CODEX_QUEUE_SPREAD_MS } from './simulator-config.data';
import { randomMs, recordActivity } from './simulator-core.util';
import { createState, openOffice } from './simulator-init.module';
import { decidePermission, forcePermission, forceReply } from './simulator-permission.module';
import { buildSnapshot } from './simulator-snapshot.module';
import { advance } from './simulator-tick.module';
import type { DemoPermissionKind } from './permission.module';
import type { DemoOptions, DemoTickResult, PermissionChannel, SimState } from './simulator.type';

export { DEMO_PROJECT_NAMES } from './simulator-projects.data';
export type { DemoOptions, DemoTickResult } from './simulator.type';

/** The demo office simulator: fake sessions, agents, requests and GitHub events, advanced by `tick`. */
export class DemoSimulator {
  private state: SimState;

  constructor(opts: DemoOptions = {}, now = Date.now()) {
    this.state = createState(opts, now);
    openOffice(this.state, now);
  }

  /** Changes how many main sessions to keep open (the timelapse generator varies this over the day). */
  setSessions(count: number): void {
    this.state.target = Math.max(0, Math.floor(count));
  }

  /**
   * A message sent by the office to a main agent (fake: nothing goes to a real session): the "Message through Crew" activity
   * and, if it was idle, the next turn starts soon, as if it answered. false = unknown agent, subagent or one that left.
   */
  receiveMessage(agentId: string, text: string, now = Date.now()): boolean {
    const { state } = this;
    const agent = state.agents.get(agentId);
    if (!agent || agent.info.kind !== 'main' || agent.removeAt !== undefined || agent.phase === 'leaving') return false;
    if (agent.info.provider === 'codex') {
      // Codex (`codex queue`): the message enters the session queue and only becomes a prompt when it goes idle.
      (agent.inbox ??= []).push(text);
      const delay = CODEX_QUEUE_MIN_MS + (hash32(`${agentId}:${text}:${now}`) % CODEX_QUEUE_SPREAD_MS);
      agent.inboxAt = Math.max(agent.inboxAt ?? 0, now + delay / state.speed);
      return true;
    }
    recordActivity(state, agent, now, describeMessage(text));
    if (agent.phase === 'idle') agent.phaseUntil = Math.min(agent.phaseUntil, now + randomMs(state, 1_500, 3_000));
    return true;
  }

  /** Advances the simulation up to `now`. */
  tick(now: number): DemoTickResult {
    return advance(this.state, now);
  }

  /** The whole office as it is at `now`. */
  snapshot(now = Date.now()): OfficeSnapshot {
    return buildSnapshot(this.state, now);
  }

  /**
   * Answer to a fake request through the office: approving, refusing or answering the question resumes work at once;
   * "answer in the terminal" only takes the request out of the office. false = unknown request or an answer that does not fit.
   */
  decidePermission(requestId: string, decision: PermissionDecision, now = Date.now()): boolean {
    return decidePermission(this.state, requestId, decision, now);
  }

  /**
   * Makes a main agent that is working (or, with none, an idle one or one waiting for a shell) ask for permission now
   * (`kind` forces a permission or an AskUserQuestion question; without it, it is drawn). For tests and screenshots; returns
   * the agent id. `provider` picks the agent tool (default: Claude Code); on Codex the request is always an approval and
   * `mode` picks the channel: 'blocking' (default) = hook, with a deadline; 'parallel' = app-server parallel channel.
   */
  forcePermission(now = Date.now(), kind?: DemoPermissionKind, provider: 'claude' | 'codex' = 'claude', mode: PermissionChannel = 'blocking'): string | undefined {
    return forcePermission(this.state, now, { kind, provider, mode });
  }

  /**
   * Makes a main agent end the turn with an end-of-turn question waiting for an answer (the "next step" box). For tests and
   * screenshots; returns the agent id.
   */
  forceReply(now = Date.now()): string | undefined {
    return forceReply(this.state, now);
  }
}
