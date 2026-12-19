// Building the PermissionRequestInfo the page shows: from a hook request, from a 'parallel' request and its plain-language explanation.
import { homedir } from 'node:os';
import { askRealCount, maskSecrets, truncate } from '../../../shared/activity/activity.module';
import { explainForLayperson } from '../../../shared/explain/explain.module';
import type { CodexDecision, PermissionRequestInfo, PlainExplanation } from '../../../shared/types.type';
import { askFormat, pickSuggestions, type parseHookInput } from '../registry-parse.module';
import type { AgentTarget } from './agents.util';
import { CODEX_DECISIONS, NO_EXPIRY, REASON_MAX } from './limits.data';
import { callSignature } from '../transcript.module';
import type { ParallelRequestInput, Pending, RegistryOptions } from './types.type';

/** A validated request from the permission hook. */
export type HookRequest = ReturnType<typeof parseHookInput>;

/** What kind of hook request it is: Codex or Claude Code, and whether it is a question (with the questions it carries). */
export interface RequestKind {
  codex: boolean;
  ask: boolean;
  questions: PermissionRequestInfo['questions'];
}

/** A question the office cannot show in full: all of them must appear (the hook only answers if each one has an answer). */
export function isPartialQuestion(req: HookRequest, { ask, questions }: RequestKind): boolean {
  return ask && (!questions?.length || questions.length !== askRealCount(req.input.questions));
}

/** What a tool call looks like to the page: its title and its arguments. */
interface ViewLike {
  title: string;
  input?: string;
  inputKind?: PermissionRequestInfo['inputKind'];
}

/** The text and icon that summarize a tool call. */
interface DescriptionLike {
  text: string;
  icon: string;
}

/** What is needed to build the info of a hook request. */
export interface HookInfoSource {
  id: string;
  now: number;
  req: HookRequest;
  desc: DescriptionLike;
  view: ViewLike;
  target: AgentTarget;
  codex: boolean;
  /** The questions of an AskUserQuestion (set only when the request is a question). */
  questions: PermissionRequestInfo['questions'] | undefined;
  ask: boolean;
}

/** Copies the title's arguments (and their kind) onto the info when there are any. */
function withInput(info: PermissionRequestInfo, view: ViewLike): void {
  if (view.input) info.input = view.input;
  if (view.inputKind) info.inputKind = view.inputKind;
}

/** The info of a request that came through the hook (without the plain-language explanation). */
export function hookRequestInfo({ id, now, req, desc, view, target, codex, questions, ask }: HookInfoSource): PermissionRequestInfo {
  const info: PermissionRequestInfo = {
    id,
    tool: req.tool,
    title: view.title,
    text: desc.text,
    icon: desc.icon,
    createdAt: now,
    expiresAt: now + req.timeoutMs,
  };
  if (codex) info.provider = 'codex';
  withInput(info, view);
  if (target.subagent) info.subagent = target.subagent;
  const suggestions = pickSuggestions(req.suggestions);
  if (suggestions.length) info.suggestions = suggestions;
  if (ask) info.questions = questions;
  return info;
}

/** Only the decisions the registry knows, in the channel's order; none = all four. */
function knownDecisions(offered: CodexDecision[]): CodexDecision[] {
  const decisions = [...new Set(offered.filter((decision) => CODEX_DECISIONS.includes(decision)))];
  return decisions.length ? decisions : [...CODEX_DECISIONS];
}

/** The info of a 'parallel' request (app-server channel): no deadline, with the decisions it offers. */
export function parallelRequestInfo(
  id: string,
  now: number,
  req: ParallelRequestInput,
  view: ViewLike & DescriptionLike,
): PermissionRequestInfo {
  const info: PermissionRequestInfo = {
    id,
    provider: 'codex',
    mode: 'parallel',
    decisions: knownDecisions(req.decisions),
    tool: req.tool,
    title: view.title,
    text: view.text,
    icon: view.icon,
    createdAt: now,
    expiresAt: NO_EXPIRY,
  };
  withInput(info, view);
  return info;
}

/** Plain-language explanation of the request: what, where and the risk (shared/explain.ts). */
export function plainExplanation(options: RegistryOptions, req: HookRequest, agentId: string): PlainExplanation | undefined {
  const agent = options.office.get(agentId);
  return explainForLayperson(req.tool, req.input, {
    agent: agent?.name,
    project: req.cwd,
    home: options.home ? options.home() : homedir(),
    recent: agent?.recent.slice(-5),
  });
}

/** Reason from the app-server, masked BEFORE being cut; '' when there is none. */
export function maskedReason(reason: string | undefined): string {
  return reason?.trim() ? truncate(maskSecrets(reason.trim()), REASON_MAX) : '';
}

/** The bookkeeping of a request that came through the hook: who it belongs to and whether it is a Codex or a question one. */
export function hookPending(
  info: PermissionRequestInfo,
  req: HookRequest,
  source: { agentId: string; now: number; ask: boolean },
): Pending {
  const codex = req.provider === 'codex';
  const request: Pending = {
    info,
    agentId: source.agentId,
    sessionId: req.sessionId,
    signature: codex ? '' : callSignature(req.tool, req.input),
    lastScanAt: 0,
    waiters: new Set(),
    idleSince: source.now,
  };
  if (codex) request.codex = true;
  if (req.agentId) request.hookAgentId = req.agentId;
  if (source.ask) request.askFormat = askFormat(req.input.questions);
  return request;
}
