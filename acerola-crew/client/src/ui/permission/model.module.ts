// Pure rules of the permission card: what it offers for each request, the plain-language view, the agent queue and the
// answers of AskUserQuestion. No DOM, so everything here is testable on its own (see permission.component.test.ts).
import { ANSWER_OTHER_MAX, ASK_TOOL, checkAnswers } from '../../../../shared/answers.module';
import { riskLabel } from '../../../../shared/explain/explain.module';
import type {
  AgentInfo,
  AskQuestion,
  PermissionAnswer,
  PermissionDecision,
  PermissionRequestInfo,
  PlainRisk,
} from '../../../../shared/types.type';
import { isLoopbackHostname } from '../../net/access.module';
import { formatDuration } from '../format.module';
import { tr } from '../../../../shared/i18n.module';

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60_000;

/** Where the card is in the answer flow. */
export type PermissionPhase = 'idle' | 'deny' | 'sending' | 'sent';

/** Where each "always allow" rule is stored, in Portuguese. */
const DESTINATIONS: Record<string, string> = {
  session: tr('só nesta sessão'),
  localSettings: tr('neste projeto, só para você'),
  projectSettings: tr('neste projeto, para todos (versionado)'),
  userSettings: tr('em todos os projetos'),
};

/** Past-tense label shown after each kind of decision. */
const DECISION_DONE: Record<PermissionDecision['behavior'], string> = {
  allow: tr('Aprovado'),
  deny: tr('Recusado'),
  answer: tr('Respondido'),
  terminal: tr('Devolvido ao terminal'),
};

/** Accepted risk levels of a plain-language explanation. */
const RISKS: ReadonlySet<string> = new Set(['baixo', 'medio', 'alto']);

/** Where the "always allow" rule is stored, in Portuguese. */
export function destinationLabel(destination: string): string {
  return DESTINATIONS[destination] ?? destination;
}

/** The label announced after a decision (the Portuguese UI text, e.g. approved, approved for this session). */
export function decisionDoneLabel(decision: PermissionDecision): string {
  return decision.forSession ? tr('Aprovado nesta sessão') : DECISION_DONE[decision.behavior];
}

/**
 * "volta ao terminal em 4 min" (when the hook gives up waiting). `seconds` counts the seconds in the last minute
 * (the Codex deadline is in seconds).
 */
export function expiryText(expiresAt: number, now: number, seconds = false): string {
  const left = expiresAt - now;
  if (left <= 0) return tr('voltando ao terminal…');
  if (left < MS_PER_MINUTE)
    return seconds ? tr('volta ao terminal em {0} s', [Math.ceil(left / MS_PER_SECOND)]) : tr('volta ao terminal em menos de 1 min');
  return tr('volta ao terminal em {0}', [formatDuration(left)]);
}

/**
 * Codex hook request past its deadline ("voltando ao terminal…"): the hook already gave up and the terminal asks for
 * approval, so the card no longer answers (the server would refuse). Claude Code (its hook may wait again) and the
 * parallel channel (no deadline): never.
 */
export function codexHookExpired(request: Pick<PermissionRequestInfo, 'provider' | 'mode' | 'expiresAt'>, now: number): boolean {
  return request.provider === 'codex' && request.mode !== 'parallel' && now >= request.expiresAt;
}

/** Note on the card of a Codex request. */
export const CODEX_PERMISSION_NOTE = tr('No Codex, a aprovação só aparece no terminal depois que você responder aqui ou o prazo acabar.');

/** What the card offers for a request (changes with the tool). */
export interface PermissionOptions {
  /** "Approve and do not ask again" (Claude Code's suggestions). */
  always: boolean;
  /** "Interrupt the agent" together with the denial. */
  interrupt: boolean;
  /** Deny only with a reason. */
  reasonRequired: boolean;
  /** Deadline counted in seconds in the last minute. */
  seconds: boolean;
  /** Short note under the preview ('' = none). */
  note: string;
}

/** What the card offers for this request: Codex and Claude Code differ in rules, interruption and reason. */
export function permissionOptions(
  request: Pick<PermissionRequestInfo, 'provider' | 'suggestions'>,
  agent: Pick<AgentInfo, 'kind' | 'background'>,
): PermissionOptions {
  if (request.provider === 'codex')
    return { always: false, interrupt: false, reasonRequired: true, seconds: true, note: CODEX_PERMISSION_NOTE };
  // Background subagent: Claude Code only shows the dialog after the hook answers.
  const blocking = agent.kind === 'sub' && !!agent.background;
  return {
    always: !!request.suggestions?.length,
    interrupt: true,
    reasonRequired: false,
    seconds: false,
    note: blocking
      ? tr(
          'Este subagente roda em segundo plano: o terminal só mostra o pedido depois que você responder aqui ou escolher “Responder no terminal”.',
        )
      : '',
  };
}

/** What the card shows of the plain-language explanation (null = request without it: the card stays as before). */
export interface PlainView {
  risk: PlainRisk;
  /** Badge class: is-baixo (green), is-medio (yellow) or is-alto (red). */
  riskClass: string;
  /** Low, medium or high risk, as the UI text. */
  riskText: string;
  what: string;
  why: string;
  context: string;
  /** The text was refined by the local Claude Code (CREW_EXPLICAR=claude). */
  refined: boolean;
}

/** Whether the request is answered by choosing (the AskUserQuestion questions), not by approving. Codex never asks. */
export function isQuestionRequest(request: Pick<PermissionRequestInfo, 'tool' | 'questions' | 'provider'> | undefined): boolean {
  return !!request && request.provider !== 'codex' && request.tool === ASK_TOOL && !!request.questions?.length;
}

/** Whether the plain explanation has a known risk and some text. */
function isUsablePlain(plain: PermissionRequestInfo['plain']): plain is NonNullable<PermissionRequestInfo['plain']> {
  return !!plain && RISKS.has(plain.risk) && !!plain.what?.trim();
}

/**
 * The explanation of a request, ready for the card. A question (AskUserQuestion) never has one; a `plain` with an
 * unknown risk or without text does not count either (the old card stays, with the details open).
 */
export function plainView(request: Pick<PermissionRequestInfo, 'tool' | 'questions' | 'provider' | 'plain'> | undefined): PlainView | null {
  const plain = request?.plain;
  if (!request || isQuestionRequest(request) || !isUsablePlain(plain)) return null;
  return {
    risk: plain.risk,
    riskClass: `is-${plain.risk}`,
    riskText: riskLabel(plain.risk),
    what: plain.what.trim(),
    why: plain.why?.trim() ?? '',
    context: plain.context?.trim() ?? '',
    refined: plain.refined === true,
  };
}

/** Hint on the card of a Codex parallel-channel request. */
export const PARALLEL_NOTE = tr('Vale quem responder primeiro: aqui ou no terminal');

/** What the card of a 'parallel' request offers: buttons per the channel's decisions (no deadline, no "Answer in the terminal"). */
export interface ParallelOptions {
  /** Approve (accept). */
  approve: boolean;
  /** Approve for this session (acceptForSession). */
  session: boolean;
  /** Deny (decline), without a reason. */
  deny: boolean;
  note: string;
}

/** undefined = the request is not from the parallel channel (permissionOptions applies). */
export function parallelOptions(request: Pick<PermissionRequestInfo, 'mode' | 'decisions'>): ParallelOptions | undefined {
  if (request.mode !== 'parallel') return undefined;
  const decisions = request.decisions ?? [];
  return {
    approve: decisions.includes('accept'),
    session: decisions.includes('acceptForSession'),
    deny: decisions.includes('decline'),
    note: PARALLEL_NOTE,
  };
}

/** Agents with a request to answer, oldest request first. */
export function permissionAgents(agents: readonly AgentInfo[]): AgentInfo[] {
  return agents
    .filter((agent) => agent.permission && agent.status !== 'offline' && agent.status !== 'done')
    .sort((first, second) => first.permission!.createdAt - second.permission!.createdAt);
}

/** Next agent with a request after `currentId` (wraps to the first at the end of the queue). */
export function nextPermissionAgent(agents: readonly AgentInfo[], currentId?: string): AgentInfo | undefined {
  const queue = permissionAgents(agents);
  if (!queue.length) return undefined;
  const index = currentId ? queue.findIndex((agent) => agent.id === currentId) : -1;
  return queue[(index + 1) % queue.length];
}

/** Whether the page was opened from the computer itself (the old rule; the server decides now, see net/access.module.ts). */
export const isLocalHostname = isLoopbackHostname;

/** What is ticked in a card question: the options (positions in the original) and "Other" (ticked, and its text). */
export interface AskChoice {
  options: readonly number[];
  otherOn: boolean;
  otherText: string;
}

/** The answer object with only the parts that are present. */
function answerBody(question: number, options: number[], other: string): PermissionAnswer {
  return { question, ...(options.length ? { options: [...options] } : {}), ...(other ? { other } : {}) };
}

/** The ticked options that exist in the question. */
function validOptions(question: AskQuestion, choice: AskChoice): number[] {
  return choice.options.filter((index) => question.options.some((option) => option.index === index));
}

/**
 * Answer to a question from what is ticked; undefined = not answered yet. Single choice: the option OR "Other";
 * multiple: the options and "Other" together. "Other" ticked without text counts as unanswered.
 */
export function answerFor(question: AskQuestion, choice: AskChoice | undefined): PermissionAnswer | undefined {
  if (!choice) return undefined;
  const other = choice.otherOn ? choice.otherText.trim().slice(0, ANSWER_OTHER_MAX) : '';
  if (choice.otherOn && !other) return undefined;
  const options = question.multiSelect || !other ? validOptions(question, choice) : [];
  if (!options.length && !other) return undefined;
  return answerBody(question.index, options, other);
}

/**
 * Body of the answer (the decision's `answers`) when every question is answered the way the server accepts; undefined
 * while one is missing (the Answer button stays off).
 */
export function buildAnswers(questions: readonly AskQuestion[], choices: ReadonlyMap<number, AskChoice>): PermissionAnswer[] | undefined {
  const answers: PermissionAnswer[] = [];
  for (const question of questions) {
    const answer = answerFor(question, choices.get(question.index));
    if (!answer) return undefined;
    answers.push(answer);
  }
  return checkAnswers(questions, answers);
}
