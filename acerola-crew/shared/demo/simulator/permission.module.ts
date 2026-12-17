// Fake permission requests, questions and end-of-turn replies of the demo simulator: how an agent stops to ask, how the office
// answers and how the agent resumes. Generators are consumed in a fixed order (simulator.golden.test.ts guards it).
import type { PendingReply, PermissionAnswer, PermissionDecision, PermissionRequestInfo } from '../../types.type';
import { codexApprovalReason, SPECIAL } from '../../activity/activity.module';
import { answerSummary, ASK_TOOL, checkAnswers } from '../../answers.module';
import { tr } from '../../i18n.module';
import { ROOT, REPLIES } from './config.data';
import { pickWith, pushNotice, randomMs, recordActivity, setStatus, type AgentActivity } from './core.util';
import { demoCodexPermission, demoPermission, type DemoPermissionKind } from '../permission.module';
import type { PermissionChannel, SimAgent, SimState } from './simulator.type';

/** The tool marker of the activities about permission requests. */
const PERMISSION_TOOL = 'PermissionRequest';
const ASK_WAIT_MIN_MS = 25_000;
const ASK_WAIT_MAX_MS = 50_000;

/** Leaves the end-of-turn question on the agent (it stays valid until the next prompt). */
export function leaveReply(state: SimState, agent: SimAgent, now: number): void {
  const pick = pickWith(REPLIES, agent.rng);
  const reply: PendingReply = {
    id: `${state.prefix}reply-${state.tag}-${++state.seq}`,
    ask: pick.ask,
    recap: pick.recap,
    options: pick.options.map((option) => ({ ...option })),
    at: now,
    blocked: true,
  };
  agent.info.reply = reply;
  state.dirty = true;
}

/** Whether the text of a Codex request is the network access one (the text comes translated: it is recognized by its start). */
function isNetworkRequest(request: PermissionRequestInfo): boolean {
  return request.text.startsWith(tr('Acesso à rede: {0}', ['\u0000']).split('\u0000')[0]);
}

/** Why the agent is waiting for the user, in words. */
function waitingReason(request: PermissionRequestInfo, codex: boolean): string {
  if (codex) return codexApprovalReason(request.tool, isNetworkRequest(request));
  return request.tool === ASK_TOOL ? tr('responder uma pergunta') : tr('aprovar uma permissão');
}

/** How a forced or drawn request is made. */
export interface AskOptions {
  /** Forces a permission or a question (tests and screenshots). */
  kind?: DemoPermissionKind;
  /** On Codex, the channel; absent = the session channel (parallel in the TUI linked to the daemon, else the hook). */
  mode?: PermissionChannel;
}

/**
 * Stops mid-turn asking for permission or asking a question (with the fake request to be answered through the office).
 * On Codex, an absent `mode` = the channel of the session.
 */
export function askPermission(state: SimState, agent: SimAgent, now: number, options: AskOptions = {}): void {
  agent.phase = 'waiting';
  // With the card to answer, the wait is longer (there is time to click).
  agent.phaseUntil = now + randomMs(state, ASK_WAIT_MIN_MS, ASK_WAIT_MAX_MS);
  const id = `${state.prefix}perm-${state.tag}-${++state.seq}`;
  const codex = agent.info.provider === 'codex';
  const source = { ...agent.project, cwd: `${ROOT}/${agent.project.name}` };
  const channel = options.mode ?? (agent.parallel ? 'parallel' : 'blocking');
  const request = codex
    ? demoCodexPermission(id, source, agent.rng, now, channel)
    : demoPermission(id, source, agent.rng, now, options.kind);
  agent.info.permission = request;
  const reason = waitingReason(request, codex);
  agent.info.waitingFor = reason;
  setStatus(state, agent, 'waiting', now);
  recordActivity(state, agent, now, SPECIAL.waiting(reason));
  const text = tr('✋ {0} precisa de você em {1}: {2}', [agent.info.name, agent.project.name, reason]);
  pushNotice(state, now, { level: 'alert', text, agentId: agent.info.id, roomId: agent.info.roomId });
}

/** The agent goes back to work after its request was answered or expired. */
export function resumeFromWaiting(state: SimState, agent: SimAgent, now: number): void {
  agent.phase = 'working';
  agent.info.waitingFor = undefined;
  delete agent.info.permission;
  setStatus(state, agent, 'working', now);
  agent.nextActionAt = now + randomMs(state, 800, 1_500);
  state.dirty = true;
}

/**
 * Codex parallel channel (like the server registry): "answer in the terminal" or a decision the channel offers (approve =
 * accept, for this session = acceptForSession, refuse = decline, without a reason); no answering questions, no "always
 * allow" and no interrupting.
 */
function parallelAccepts(request: PermissionRequestInfo, decision: PermissionDecision): boolean {
  if (decision.behavior === 'terminal') return true;
  if (decision.behavior === 'answer' || decision.suggestion !== undefined || decision.interrupt) return false;
  const offered = decision.behavior === 'deny' ? 'decline' : decision.forSession ? 'acceptForSession' : 'accept';
  return !!request.decisions?.includes(offered);
}

/** Codex hook (like the server): no answers, no "always allow" or interrupting, and a refusal only with a reason. */
function codexHookRefuses(decision: PermissionDecision): boolean {
  const refusalWithoutReason = decision.behavior === 'deny' && !decision.message?.trim();
  return decision.behavior === 'answer' || decision.suggestion !== undefined || !!decision.interrupt || refusalWithoutReason;
}

/** Whether the channel of the request accepts this decision. */
function channelAccepts(request: PermissionRequestInfo, decision: PermissionDecision): boolean {
  if (request.mode === 'parallel') return parallelAccepts(request, decision);
  if (decision.forSession) return false;
  return !(request.provider === 'codex' && codexHookRefuses(decision));
}

/** The activity that records a decision made in the office (approved, refused or answered). */
/** What `decisionActivity` describes: the request, the decision and the checked answers (for a question). */
interface DecisionRecord {
  request: PermissionRequestInfo;
  decision: PermissionDecision;
  answers?: PermissionAnswer[];
}

function decisionActivity({ request, decision, answers }: DecisionRecord): AgentActivity {
  const { title } = request;
  if (answers) {
    return {
      kind: 'other',
      icon: '💬',
      text: tr('Respondido no Crew'),
      detail: answerSummary(request.questions ?? [], answers),
      tool: PERMISSION_TOOL,
    };
  }
  if (decision.behavior === 'allow') {
    const text = decision.forSession
      ? tr('Aprovado no Crew (nesta sessão)')
      : decision.suggestion !== undefined
        ? tr('Aprovado no Crew (sempre permitir)')
        : tr('Aprovado no Crew');
    return { kind: 'other', icon: '✅', text, detail: title, tool: PERMISSION_TOOL };
  }
  // The parallel channel does not carry the reason to Codex.
  const detail = decision.message && request.mode !== 'parallel' ? `${title} — ${decision.message}` : title;
  return { kind: 'wait', icon: '🚫', text: tr('Recusado no Crew'), detail, tool: PERMISSION_TOOL };
}

/** Whether the decision fits the request: its channel accepts it and a question is only answered with valid answers. */
function decisionFits(request: PermissionRequestInfo, decision: PermissionDecision, answers: PermissionAnswer[] | undefined): boolean {
  if (!channelAccepts(request, decision)) return false;
  if (decision.behavior === 'answer') return !!answers;
  return !(decision.behavior === 'allow' && request.tool === ASK_TOOL);
}

/**
 * Answer to a fake request through the office: approving, refusing or answering the question resumes work at once;
 * "answer in the terminal" only takes the request out of the office (the agent keeps waiting a little). false = unknown
 * request (already answered or from another instance) or an answer that does not fit (a question is only answered with
 * the answers, checked like on the server).
 */
export function decidePermission(state: SimState, requestId: string, decision: PermissionDecision, now: number): boolean {
  const agent = [...state.agents.values()].find((candidate) => candidate.info.permission?.id === requestId);
  if (!agent || agent.phase !== 'waiting') return false;
  const request = agent.info.permission!;
  const asking = decision.behavior === 'answer' && request.tool === ASK_TOOL;
  const answers = asking ? checkAnswers(request.questions ?? [], decision.answers) : undefined;
  if (!decisionFits(request, decision, answers)) return false;
  delete agent.info.permission;
  state.dirty = true;
  if (decision.behavior === 'terminal') {
    agent.phaseUntil = Math.min(agent.phaseUntil, now + randomMs(state, 3_000, 8_000));
    return true;
  }
  recordActivity(state, agent, now, decisionActivity({ request, decision, answers }));
  resumeFromWaiting(state, agent, now);
  return true;
}

/** Options of `forcePermission`. */
export interface ForcePermissionOptions {
  kind?: DemoPermissionKind;
  provider?: 'claude' | 'codex';
  mode?: PermissionChannel;
}

/**
 * Makes a main agent that is working (or, with none, an idle one or one waiting for a shell) ask for permission now.
 * For tests and screenshots; returns the agent id.
 */
export function forcePermission(state: SimState, now: number, options: ForcePermissionOptions = {}): string | undefined {
  const { kind, provider = 'claude', mode = 'blocking' } = options;
  const mains = [...state.agents.values()].filter(
    (agent) => agent.info.kind === 'main' && agent.removeAt === undefined && (agent.info.provider ?? 'claude') === provider,
  );
  const agent =
    mains.find((candidate) => candidate.phase === 'working') ??
    mains.find((candidate) => candidate.phase === 'idle') ??
    mains.find((candidate) => candidate.phase === 'shell');
  if (!agent) return undefined;
  if (agent.phase !== 'working') {
    agent.phase = 'working';
    agent.actionsLeft = 3;
    setStatus(state, agent, 'working', now);
  }
  askPermission(state, agent, now, { kind, mode });
  return agent.info.id;
}

/** Makes a main agent end the turn with an end-of-turn question waiting for an answer. For tests and screenshots. */
export function forceReply(state: SimState, now: number): string | undefined {
  const mains = [...state.agents.values()].filter(
    (agent) => agent.info.kind === 'main' && agent.removeAt === undefined && (agent.info.provider ?? 'claude') === 'claude',
  );
  const agent = mains.find((candidate) => candidate.phase === 'idle') ?? mains[0];
  if (!agent) return undefined;
  if (agent.phase !== 'idle') {
    agent.phase = 'idle';
    agent.phaseUntil = now + randomMs(state, 30_000, 75_000);
    setStatus(state, agent, 'idle', now);
  }
  leaveReply(state, agent, now);
  return agent.info.id;
}
