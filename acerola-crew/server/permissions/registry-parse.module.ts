// Pure functions of the permission request registry (registry.ts): validation of the hook JSON (parseHookInput) and of
// the page decision (parseDecision, parseAnswers), the "always allow" suggestions (pickSuggestions), the check of
// AskUserQuestion answers against the original format (askFormat, fitsFormat), the decision rules per request kind
// (Claude Code, Codex and the parallel channel), and applyPermission, which Office uses on the snapshot. Nothing here
// keeps state or imports from registry.ts, which re-exports what the other modules already imported from it.
import { codexApprovalReason, maskSecrets, truncate } from '../../shared/activity/activity.module';
import { ANSWER_OTHER_MAX, ASK_TOOL } from '../../shared/answers.module';
import { tr } from '../../shared/i18n.module';
import type {
  AgentInfo,
  CodexDecision,
  PermissionAnswer,
  PermissionDecision,
  PermissionRequestInfo,
  PermissionSuggestionInfo,
} from '../../shared/types.type';
import { networkTitlePrefix } from './codex.util';

/** Time the hook waits by default (it sends its own in `timeout_ms`). */
export const DEFAULT_TIMEOUT_MS = 300_000;
/** Shortest timeout a permission request may have, in milliseconds. */
export const MIN_TIMEOUT_MS = 5_000;
/** Longest timeout a permission request may have (24 hours), in milliseconds. */
export const MAX_TIMEOUT_MS = 24 * 60 * 60_000;

const DESTINATIONS = new Set(['session', 'localSettings', 'projectSettings', 'userSettings']);
const MAX_SUGGESTIONS = 4;
const MAX_MESSAGE = 1_000;
const RULE_MAX = 160;
/** Answers in an `answer` decision (AskUserQuestion asks up to 4 questions). */
const MAX_ANSWERS = 4;

/** Validation error of the body coming from the hook (becomes a 400). */
export class InvalidRequest extends Error {}

/** ORIGINAL format of an AskUserQuestion question: to check the answers, which come back by position. */
export interface AskFormat {
  multiSelect: boolean;
  /** How many options the original has (including those Crew does not show). */
  options: number;
}

/** A plain JSON object, read loosely as a record with string keys. */
export type Rec = Record<string, unknown>;

/** Returns the value as a plain object record, or undefined when it is not one. */
export function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

function shortStr(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : undefined;
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Request answered with `answer` (the AskUserQuestion questions; Codex does not send them through the hook). */
export function isQuestion(info: { tool: string; provider?: string }): boolean {
  return info.tool === ASK_TOOL && info.provider !== 'codex';
}

/** Codex does not accept interrupting or "always allow" (its hook only approves or refuses with a reason; "this session" only on the parallel channel). */
export function unsupportedByCodex(info: PermissionRequestInfo, pageDecision: PermissionDecision): boolean {
  return (
    info.provider === 'codex' &&
    (pageDecision.interrupt === true ||
      pageDecision.suggestion !== undefined ||
      (pageDecision.forSession === true && info.mode !== 'parallel'))
  );
}

/**
 * For a 'parallel' request: the decision for the app-server (allow -> accept or, with forSession, acceptForSession; deny ->
 * decline), 'terminal' (only closes the card in the office) or why the page's decision does not fit.
 */
export function parallelChoice(
  info: PermissionRequestInfo,
  pageDecision: PermissionDecision,
): CodexDecision | 'terminal' | 'unsupported' | 'invalid-answer' {
  if (pageDecision.behavior === 'terminal') return 'terminal';
  if (pageDecision.behavior === 'answer') return 'invalid-answer';
  if (pageDecision.interrupt === true || pageDecision.suggestion !== undefined) return 'unsupported';
  const decision: CodexDecision = pageDecision.behavior === 'deny' ? 'decline' : pageDecision.forSession ? 'acceptForSession' : 'accept';
  return info.decisions?.includes(decision) ? decision : 'unsupported';
}

/**
 * The decision does not fit the request kind: `answer` only applies to questions, and a question is not approved without the
 * answers (refusing and "answer in the terminal" apply to both).
 */
export function wrongKind(info: PermissionRequestInfo, pageDecision: PermissionDecision): boolean {
  return pageDecision.behavior === 'answer'
    ? !isQuestion(info) || !info.questions?.length
    : pageDecision.behavior === 'allow' && isQuestion(info);
}

/** ORIGINAL format of the AskUserQuestion questions, by position. */
export function askFormat(raw: unknown): Array<AskFormat | undefined> {
  if (!Array.isArray(raw)) return [];
  return raw.map((question) => {
    const record = rec(question);
    return record
      ? { multiSelect: record.multiSelect === true, options: Array.isArray(record.options) ? record.options.length : 0 }
      : undefined;
  });
}

/** Real questions (with text) in the original: all of them must appear in the office for it to be answered there. */
export function askCount(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  return raw.filter((question) => {
    const text = rec(question)?.question;
    return typeof text === 'string' && !!text.trim();
  }).length;
}

/** The answer fits the question's original format (option positions and how many choices). */
export function fitsFormat(format: AskFormat | undefined, answer: PermissionAnswer): boolean {
  if (!format) return false;
  const options = answer.options ?? [];
  if (options.some((i) => i >= format.options)) return false;
  return format.multiSelect || options.length + (answer.other ? 1 : 0) === 1;
}

/** Agent that can still receive a request (has not left or finished). */
export function present(agent: AgentInfo | undefined): agent is AgentInfo {
  return !!agent && agent.status !== 'offline' && agent.status !== 'done';
}

/** "Bash(npm test:*)" from {toolName, ruleContent}. */
function ruleText(raw: unknown): string | undefined {
  const record = rec(raw);
  const tool = shortStr(record?.toolName, 200);
  if (!tool) return undefined;
  const content = typeof record?.ruleContent === 'string' && record.ruleContent.trim() ? record.ruleContent : undefined;
  return truncate(maskSecrets(content ? `${tool}(${content})` : tool), RULE_MAX);
}

/**
 * "Always allow" suggestions that Crew offers: only `addRules` with `behavior: "allow"` to a known destination. The page picks
 * by position and the hook applies the ORIGINAL suggestion it received from Claude Code (the server never invents rules).
 */
export function pickSuggestions(raw: unknown): PermissionSuggestionInfo[] {
  if (!Array.isArray(raw)) return [];
  const out: PermissionSuggestionInfo[] = [];
  raw.forEach((suggestion, index) => {
    const record = rec(suggestion);
    if (
      !record ||
      record.type !== 'addRules' ||
      record.behavior !== 'allow' ||
      typeof record.destination !== 'string' ||
      !DESTINATIONS.has(record.destination)
    )
      return;
    const rules = Array.isArray(record.rules) ? record.rules.map(ruleText).filter((x): x is string => !!x) : [];
    if (!rules.length || out.length >= MAX_SUGGESTIONS) return;
    out.push({ index, rules: rules.slice(0, 4), destination: record.destination });
  });
  return out;
}

/**
 * Puts the pending request on the agent in the snapshot (a copy already cloned by Office). While there is a request, the agent
 * shows as 'waiting' — including the background subagent, whose dialog only shows in the terminal after the hook answers
 * (Claude Code's session registry does not say it is waiting).
 */
export function applyPermission(agent: AgentInfo, permission: PermissionRequestInfo | undefined): AgentInfo {
  if (!permission || !present(agent)) return agent;
  agent.permission = permission;
  if (agent.status !== 'waiting') {
    agent.status = 'waiting';
    agent.statusSince = permission.createdAt;
  }
  // Codex: the request (hook or parallel channel) is always an approval and overrides the wait the source has set (the
  // request_user_input question never overrides a pending approval). Claude Code: the source's wait wins.
  if (permission.provider === 'codex')
    agent.waitingFor = codexApprovalReason(permission.tool, permission.title.startsWith(networkTitlePrefix()));
  else agent.waitingFor ??= isQuestion(permission) ? tr('responder uma pergunta') : tr('aprovar uma permissão');
  return agent;
}

/**
 * Validates the hook JSON (the same that Claude Code delivers on stdin, with `timeout_ms` from the hook). The Codex hook also
 * sends `provider: "codex"`, the account (`account`, the basename of CODEX_HOME) and its path (`codexHome`); in it, `agent_id`
 * is the subagent's thread (and `session_id`, the root thread).
 */
export function parseHookInput(raw: unknown): {
  provider?: 'codex';
  account?: string;
  codexHome?: string;
  sessionId: string;
  agentId?: string;
  agentType?: string;
  cwd?: string;
  tool: string;
  input: Rec;
  suggestions: unknown;
  timeoutMs: number;
} {
  const record = rec(raw);
  const sessionId = shortStr(record?.session_id, 200);
  const tool = shortStr(record?.tool_name, 200);
  if (!record || !sessionId || !tool) throw new InvalidRequest(tr('esperado o JSON do hook PermissionRequest (session_id e tool_name)'));
  const timeout = typeof record.timeout_ms === 'number' && Number.isFinite(record.timeout_ms) ? record.timeout_ms : DEFAULT_TIMEOUT_MS;
  const codex = record.provider === 'codex';
  return {
    ...(codex ? { provider: 'codex' as const, account: shortStr(record.account, 200), codexHome: shortStr(record.codexHome, 4_096) } : {}),
    sessionId,
    agentId: shortStr(record.agent_id, 200),
    agentType: shortStr(record.agent_type, 120),
    cwd: shortStr(record.cwd, 4_096),
    tool,
    input: rec(record.tool_input) ?? {},
    suggestions: codex ? undefined : record.permission_suggestions,
    timeoutMs: Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, timeout)),
  };
}

/**
 * Answers of an `answer` decision: up to MAX_ANSWERS, each with the question's position, the option positions (distinct; kept
 * in ascending order) and/or the free text (trimmed, up to ANSWER_OTHER_MAX). Whether they match the request's questions is
 * checked by the registry (it decides).
 */
function parseAnswers(raw: unknown): PermissionAnswer[] | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_ANSWERS) return undefined;
  const out: PermissionAnswer[] = [];
  for (const item of raw) {
    const answer = parseAnswer(item);
    if (!answer) return undefined;
    out.push(answer);
  }
  return out;
}

/** One answer: the question position plus the optional option positions and free text; undefined when malformed. */
function parseAnswer(item: unknown): PermissionAnswer | undefined {
  const record = rec(item);
  if (!record || !isIndex(record.question)) return undefined;
  const answer: PermissionAnswer = { question: record.question };
  if (record.options !== undefined) {
    const options = parseOptionIndexes(record.options);
    if (!options) return undefined;
    if (options.length) answer.options = options.slice().sort((x, y) => x - y);
  }
  if (record.other !== undefined) {
    const other = parseOtherText(record.other);
    if (other === undefined) return undefined;
    if (other) answer.other = other;
  }
  return answer;
}

/** Distinct option positions, or undefined when the value is not a list of distinct indexes. */
function parseOptionIndexes(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw) || !raw.every(isIndex) || new Set(raw).size !== raw.length) return undefined;
  return raw as number[];
}

/** Trimmed free text of an answer, or undefined when it is not a string or is too long. */
function parseOtherText(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const other = raw.trim();
  return other.length > ANSWER_OTHER_MAX ? undefined : other;
}

/** Body of a decision coming from the page. */
export function parseDecision(raw: unknown): PermissionDecision | undefined {
  const record = rec(raw);
  if (record?.behavior === 'answer') {
    const answers = parseAnswers(record.answers);
    return answers ? { behavior: 'answer', answers } : undefined;
  }
  if (!record || (record.behavior !== 'allow' && record.behavior !== 'deny' && record.behavior !== 'terminal')) return undefined;
  const decision: PermissionDecision = { behavior: record.behavior };
  if (record.behavior === 'deny') applyDenyFields(decision, record);
  if (record.behavior === 'allow' && !applyAllowFields(decision, record)) return undefined;
  return decision;
}

/** Copies the optional message and interrupt flag of a deny decision. */
function applyDenyFields(decision: PermissionDecision, record: Rec): void {
  if (typeof record.message === 'string' && record.message.trim()) decision.message = record.message.trim().slice(0, MAX_MESSAGE);
  if (record.interrupt === true) decision.interrupt = true;
}

/** Copies the optional suggestion and forSession flag of an allow decision; false when the suggestion is invalid. */
function applyAllowFields(decision: PermissionDecision, record: Rec): boolean {
  if (record.suggestion !== undefined) {
    if (typeof record.suggestion !== 'number' || !Number.isInteger(record.suggestion) || record.suggestion < 0) return false;
    decision.suggestion = record.suggestion;
  }
  if (record.forSession === true) decision.forSession = true;
  return true;
}
