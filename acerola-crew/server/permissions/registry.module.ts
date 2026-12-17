// Answering from the office: registry of the pending permission requests.
//
// The PermissionRequest hook of Claude Code (mod/crew-permissoes/hooks/permission-hook.mjs, through the crew-permissoes
// plugin) sends each request to POST /api/permissions and waits for the decision at GET /api/permissions/:id/wait (long-poll).
// The page answers at POST /api/permissions/:id/decision. The registry:
// - only accepts the request if some local page is open and the session is known (otherwise the hook exits right away
//   and the terminal goes on as usual);
// - publishes the request on the agent (AgentInfo.permission, via Office) and warns in the feed;
// - hands the decision to the hook (allow/deny, or the answers to an AskUserQuestion) or releases it with no decision
//   ("answer in the terminal");
// - discards orphan requests: the hook's timeout, a hook that died (with nobody waiting), an agent that left, and a
//   request answered in the terminal itself (the tool_result shows up in the transcript).
//
// Codex uses the same routes (PermissionRequest hook of mod/crew-codex/hook.mjs, with `provider: "codex"` and the
// account in the body). Differences: the agent is matched by the thread (agent_id ?? session_id) among the Codex agents;
// no suggestions or questions; refusing only with a reason (without interrupting); no lookup of the answer in the
// transcript (in Codex the terminal only asks for approval after the hook ends, so it is never answered there while the
// hook waits).
//
// Codex parallel channel (TUI attached to the daemon, server/sources/codex/appserver/service.ts): the request comes in
// through registerParallel in 'parallel' mode, with no deadline and no hook waiting; the first answer counts (office or
// terminal). The office's decision goes to the app-server (ParallelSink.decide) and the card only closes with
// resolveParallel (serverRequest/resolved: the answer may have lost the race), with the agent leaving, or, decided
// here, after RESOLVED_KEEP_MS without confirmation. On a thread served by the channel, the Codex hook gets
// {skip: 'parallel'} and exits without deciding; if it arrived first (race), registerParallel for the same thread
// releases it.
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { askRealCount, describeTool, maskSecrets, truncate } from '../../shared/activity/activity.module';
import { answerSummary, checkAnswers } from '../../shared/answers.module';
import { explainForLayperson } from '../../shared/explain/explain.module';
import type {
  Activity,
  AgentInfo,
  CodexDecision,
  PermissionAnswer,
  PermissionDecision,
  PermissionRequestInfo,
  PlainExplanation,
} from '../../shared/types.type';
import { errMsg, log } from '../log.module';
import { toolView } from '../sources/terminal.module';
import { codexToolView } from './codex.util';
import {
  askCount,
  askFormat,
  DEFAULT_TIMEOUT_MS,
  fitsFormat,
  isQuestion,
  parallelChoice,
  parseHookInput,
  pickSuggestions,
  present,
  rec,
  unsupportedByCodex,
  wrongKind,
  type AskFormat,
} from './registry-parse.module';
import { callSignature, scanToolCall } from './transcript.module';
import { tr } from '../../shared/i18n.module';

export {
  applyPermission,
  DEFAULT_TIMEOUT_MS,
  InvalidRequest,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  parseDecision,
  pickSuggestions,
} from './registry-parse.module';

/** Grace period after the hook's timeout before the request disappears on its own. */
export const EXPIRY_GRACE_MS = 5_000;
/** Longest answer of a long-poll (the hook asks again right after). */
export const WAIT_MAX_MS = 25_000;
/** With no hook waiting for this long = the hook died (cancelled, timed out, session interrupted). */
export const ORPHAN_MS = 8_000;
/** Decision kept for the hook that was between two waits to come collect it. */
export const RESOLVED_KEEP_MS = 30_000;
/** Minimum interval between checks of a request's transcript. */
export const SCAN_EVERY_MS = 1_000;
/** Main agent that was waiting (dialog open) and stopped waiting this long ago: answered in the terminal. */
export const LEFT_WAITING_MS = 3_000;
/** Maximum number of requests waiting at the same time; more are refused. */
export const MAX_PENDING = 32;
/**
 * Long wait (CREW_PERMISSION_TIMEOUT above the default) with no page answering for this long, and with no phone that can
 * join later: the request goes back to the terminal (otherwise it would stay up to 24 h where nobody sees it; in
 * background subagents the terminal only shows the dialog when the hook ends).
 */
export const UNWATCHED_MS = 5 * 60_000;

/** Decisions of the app-server that the registry knows (the default list for a 'parallel' request). */
const CODEX_DECISIONS: readonly CodexDecision[] = ['accept', 'acceptForSession', 'decline', 'cancel'];
/** 'parallel': no deadline (neither the clock nor the page reads the expiresAt of these requests). */
const NO_EXPIRY = Number.MAX_SAFE_INTEGER;
/** Reason of the request (app-server) in the activity detail. */
const REASON_MAX = 300;
const PARALLEL_DONE: Readonly<Record<CodexDecision, string>> = {
  accept: tr('Aprovado no Crew'),
  acceptForSession: tr('Aprovado no Crew (nesta sessão)'),
  decline: tr('Recusado no Crew'),
  cancel: tr('Recusado no Crew (e interrompido)'),
};

/** What the registry uses from Office (minimal interface: makes testing easier). */
export interface OfficeLike {
  get(id: string): AgentInfo | undefined;
  list(): AgentInfo[];
  markDirty(): void;
  addActivity(id: string, activity: Activity, current: boolean, opts?: { feed?: boolean }): void;
  /** Warning "asks permission" or "has a question" (same dedupe as the "needs you" warning of the status). */
  noticePermission(id: string, what: string, kind?: 'permission' | 'question'): void;
}

/** Options for PermissionRegistry: the office, the viewers, the transcript lookup, the Codex account, demo hooks, clock and limits. */
export interface RegistryOptions {
  office: OfficeLike;
  /** Connected local pages (Hub.localSize): with none, the request is not diverted from the terminal. */
  viewers: () => number;
  /** Transcript of a present agent (ClaudeWatcher.transcriptPathOf). */
  transcriptPathOf?: (agentId: string) => string | undefined;
  /**
   * Codex account (AgentInfo.account) of a Codex hook request, by the CODEX_HOME folder it sends (the basename the hook
   * computes does not know the disambiguated ids, e.g. ".codex~2"). undefined = the hook's account applies.
   */
  codexAccount?: (account: string | undefined, codexHome: string | undefined) => string | undefined;
  /** Decision for a fictitious demo request (Office.decideDemoPermission); true = it was a demo one. */
  demoDecide?: (id: string, decision: PermissionDecision) => boolean;
  /** Detail of a fictitious demo request (the snapshot already carries it). */
  demoDetail?: (id: string) => PermissionRequestInfo | undefined;
  /** The user's home folder, to say "in Claude Code's internal notebook" instead of the path (default: os.homedir()). */
  home?: () => string | undefined;
  /**
   * Refines the plain-language explanation (CREW_EXPLICAR=claude, permissions/explain-claude.ts): returns the new `what`
   * or undefined to keep the heuristic one. Runs after the registry; the risk never changes.
   */
  refine?: (info: PermissionRequestInfo, plain: PlainExplanation) => Promise<string | undefined>;
  now?: () => number;
  /** Interval of the internal clock (start). */
  tickMs?: number;
  orphanMs?: number;
  resolvedKeepMs?: number;
  maxPending?: number;
}

/** parallel = the thread is served by Codex's parallel channel (the request arrives through the app-server). */
export type SkipReason = 'no-viewers' | 'unknown-session' | 'unsupported-tool' | 'too-many' | 'parallel';
/** Result of register: the request id and its expiry, or the reason it was skipped. */
export type RegisterResult = { id: string; expiresAt: number } | { skip: SkipReason };
/** replaced = Codex hook request swapped for the 'parallel' request of the same thread (the hook exits without deciding). */
export type ReleaseReason = 'terminal' | 'answered' | 'expired' | 'orphan' | 'gone' | 'unwatched' | 'shutdown' | 'replaced';

/** Approval request from Codex's parallel channel (app-server), for registerParallel. */
export interface ParallelRequestInput {
  /** Unique key of the request in the channel (e.g. `<account>:<requestId>`). */
  key: string;
  /** Codex account (Crew's id, already disambiguated) and thread. */
  account: string;
  threadId: string;
  tool: string; // 'exec_command' | 'apply_patch' (names from codexToolView)
  input: Record<string, unknown>;
  cwd?: string;
  reason?: string;
  decisions: CodexDecision[];
}

/** The Codex app-server channel the registry hands decisions to and asks about served threads. */
export interface ParallelSink {
  /** Passes the decision on to the app-server. 'gone' = the request was already answered/cancelled there. */
  decide(key: string, decision: CodexDecision): Promise<'ok' | 'gone' | 'unavailable'>;
  /** The thread is now served by the parallel channel (the hook must exit without deciding). */
  owns(account: string, threadId: string): boolean;
}

/**
 * Answer to a hook wait. `answer`: the answers by position (the hook swaps them for the original texts of the
 * AskUserQuestion it received from Claude Code).
 */
export type WaitResult =
  | { status: 'pending' }
  | { status: 'decided'; behavior: 'allow' | 'deny'; message?: string; interrupt?: boolean; suggestion?: number }
  | { status: 'decided'; behavior: 'answer'; answers: PermissionAnswer[] }
  | { status: 'released'; reason: ReleaseReason };

/**
 * invalid = unknown rule suggestion (or `forSession` on a Claude Code request); invalid-answer = decision that does not
 * fit the kind of request (a question is answered with `answer`, and only that) or answers that do not match the
 * questions; unsupported = Codex does not accept it (interrupting, "always allow" or, on a 'parallel' request, a
 * decision it does not offer); unavailable = 'parallel' request whose channel with the app-server is not available (the
 * decision did not go out).
 */
export type DecideResult = 'ok' | 'not-found' | 'conflict' | 'invalid' | 'invalid-answer' | 'unsupported' | 'unavailable';

interface Waiter {
  done: (result: WaitResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface Pending {
  /** Full version (with `input`): GET /api/permissions/:id. */
  info: PermissionRequestInfo;
  /** Codex request (without the lookup of the answer in the transcript). */
  codex?: boolean;
  /** Question (AskUserQuestion): the format of `tool_input.questions`, by position (undefined = invalid input). */
  askFormat?: Array<AskFormat | undefined>;
  agentId: string;
  sessionId: string;
  /** agent_id of the hook (subagent request). */
  hookAgentId?: string;
  signature: string;
  toolUseId?: string;
  lastScanAt: number;
  /** The session registry already showed the main agent waiting (the dialog opened in the terminal). */
  sawWaiting?: boolean;
  /** Since when it stopped waiting (after having waited). */
  notWaitingSince?: number;
  waiters: Set<Waiter>;
  /** Since when no hook is waiting. */
  idleSince: number;
  outcome?: Exclude<WaitResult, { status: 'pending' }>;
  resolvedAt?: number;
  /** 'parallel' request (app-server channel). In it, `sessionId` is the thread. */
  parallel?: ParallelState;
}

interface ParallelState {
  key: string;
  /** The office's decision on its way to the app-server or already delivered (only one per request). */
  sent?: CodexDecision;
  /** When the app-server accepted the decision from here (the card waits for resolveParallel). */
  sentAt?: number;
}

/** Holds the pending permission requests: accepts them from the hook, shows them in the office and delivers the decisions back. */
export class PermissionRegistry {
  private pending = new Map<string, Pending>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private seq = 0;
  private readonly now: () => number;
  private readonly orphanMs: number;
  private readonly resolvedKeepMs: number;
  private readonly maxPending: number;
  private sink: ParallelSink | undefined;
  /** ParallelRequestInput.key → id of the open 'parallel' request. */
  private byKey = new Map<string, string>();
  /** Since when there is no page answering (null = there is one). */
  private unwatchedSince: number | null = null;

  constructor(private readonly opts: RegistryOptions) {
    this.now = opts.now ?? Date.now;
    this.orphanMs = opts.orphanMs ?? ORPHAN_MS;
    this.resolvedKeepMs = opts.resolvedKeepMs ?? RESOLVED_KEEP_MS;
    this.maxPending = opts.maxPending ?? MAX_PENDING;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (err) {
        log.warnOnce(`permissions-tick:${errMsg(err)}`, tr('Pedidos de permissão: falha no relógio ({0}).', [errMsg(err)]));
      }
    }, this.opts.tickMs ?? 500);
    this.timer.unref?.();
  }

  /** Codex parallel channel (CodexAppServerService); undefined = off. */
  setParallelSink(sink: ParallelSink | undefined): void {
    this.sink = sink;
  }

  /** Stops the clock and releases whoever is waiting (the hook exits without deciding). */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const request of this.pending.values()) if (!request.outcome) this.release(request, 'shutdown');
  }

  /** Open requests (without a decision). */
  get size(): number {
    let count = 0;
    for (const request of this.pending.values()) if (!request.outcome) count++;
    return count;
  }

  /**
   * Registers a request coming from the hook. `{skip}` = do not divert (the hook exits right away and the terminal goes on):
   * a question the office cannot show in full, nobody watching, unknown session, or too many requests. Invalid body: throws
   * InvalidRequest.
   */
  register(raw: unknown): RegisterResult {
    const req = parseHookInput(raw);
    const codex = req.provider === 'codex';
    const desc = codex ? codexToolView(req.tool, req.input, req.cwd) : describeTool(req.tool, req.input);
    const questions = 'questions' in desc ? desc.questions : undefined;
    const ask = isQuestion(req);
    // Question: all of them must appear in the office (the hook only answers if each one has an answer).
    if (ask && (!questions?.length || questions.length !== askRealCount(req.input.questions))) return { skip: 'unsupported-tool' };
    const account = codex ? (this.opts.codexAccount?.(req.account, req.codexHome) ?? req.account) : undefined;
    // Codex thread served by the parallel channel (the call's: the subagent has its own): the request comes through the
    // app-server, the hook exits without deciding.
    if (codex && this.sink?.owns(account ?? '', req.agentId ?? req.sessionId)) return { skip: 'parallel' };
    // Nobody to see it: the request is not diverted from the terminal.
    if (this.opts.viewers() <= 0) return { skip: 'no-viewers' };
    const target = codex
      ? this.resolveCodexAgent(req.sessionId, req.agentId, req.agentType, account)
      : this.resolveAgent(req.sessionId, req.agentId, req.agentType);
    if (!target) return { skip: 'unknown-session' };
    // One card only: the agent already has a parallel channel request (the channel serves this session).
    if (codex && this.openParallelOf(target.id)) return { skip: 'parallel' };
    if (this.size >= this.maxPending) return { skip: 'too-many' };

    const now = this.now();
    const id = `p-${now.toString(36)}-${++this.seq}-${randomBytes(9).toString('base64url')}`;
    // Codex: title, summary and arguments by its tool names (permissions/codex.ts).
    const view = 'title' in desc ? desc : toolView(req.tool, req.input, req.cwd);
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
    if (view.input) info.input = view.input;
    if (view.inputKind) info.inputKind = view.inputKind;
    if (target.subagent) info.subagent = target.subagent;
    const suggestions = pickSuggestions(req.suggestions);
    if (suggestions.length) info.suggestions = suggestions;
    if (ask) info.questions = questions;
    // Plain-language explanation: what, where and the risk (shared/explain.ts). Not for questions.
    if (!ask) {
      const agent = this.opts.office.get(target.id);
      const plain = explainForLayperson(req.tool, req.input, {
        agent: agent?.name,
        project: req.cwd,
        home: this.opts.home ? this.opts.home() : homedir(),
        recent: agent?.recent.slice(-5),
      });
      if (plain) info.plain = plain;
    }

    const request: Pending = {
      info,
      agentId: target.id,
      sessionId: req.sessionId,
      signature: codex ? '' : callSignature(req.tool, req.input),
      lastScanAt: 0,
      waiters: new Set(),
      idleSince: now,
    };
    if (codex) request.codex = true;
    if (req.agentId) request.hookAgentId = req.agentId;
    if (ask) request.askFormat = askFormat(req.input.questions);
    this.pending.set(id, request);

    const subagentSuffix = target.subagent ? tr(' (subagente {0})', [target.subagent]) : '';
    const first = info.questions?.[0]?.question;
    if (first) {
      const all = info.questions!.map((question) => question.question).join(' · ');
      this.opts.office.addActivity(
        target.id,
        {
          id: `${target.id}#perm:${id}`,
          at: now,
          kind: 'wait',
          icon: '❓',
          text: truncate(tr('Pergunta: {0}', [first]), 46),
          detail: truncate(all, 300),
          tool: 'PermissionRequest',
        },
        false,
      );
      this.opts.office.noticePermission(target.id, `${truncate(first, 120)}${subagentSuffix}`, 'question');
    } else {
      this.opts.office.addActivity(
        target.id,
        {
          id: `${target.id}#perm:${id}`,
          at: now,
          kind: 'wait',
          icon: '🔐',
          text: truncate(tr('Pede permissão: {0}', [desc.text]), 46),
          detail: view.title,
          tool: 'PermissionRequest',
        },
        false,
      );
      this.opts.office.noticePermission(target.id, `${desc.text}${subagentSuffix}`);
    }
    this.opts.office.markDirty();
    if (info.plain && this.opts.refine) this.refine(request, info.plain);
    return { id, expiresAt: info.expiresAt + EXPIRY_GRACE_MS };
  }

  /** Replaces the `what` of the explanation with the refined one when it arrives, if the request is still open. Never throws. */
  private refine(request: Pending, plain: PlainExplanation): void {
    this.opts.refine!(request.info, plain)
      .then((what) => {
        if (!what || request.outcome || !this.pending.has(request.info.id)) return;
        request.info.plain = { ...plain, what, refined: true };
        this.opts.office.markDirty();
      })
      .catch((err) =>
        log.warnOnce(
          `permissions-refine:${errMsg(err)}`,
          tr('Explicação do pedido: o refino falhou ({0}); fica a explicação automática.', [errMsg(err)]),
        ),
      );
  }

  /**
   * Approval request from Codex's parallel channel ('parallel'): it comes in even without an open page (nothing waits) and
   * without a deadline. The same open `key` returns the same id (thread/resume and each reconnection resend the pending ones).
   * The agent is the thread's (the account breaks ties). Codex hook requests waiting on that thread and that agent (race)
   * are released: the hook exits without deciding and there is only one card.
   */
  registerParallel(req: ParallelRequestInput): { id: string } | { skip: SkipReason } {
    const known = this.byKey.get(req.key);
    if (known !== undefined) return { id: known };
    const target = this.resolveCodexAgent(req.threadId, undefined, undefined, req.account);
    if (!target) return { skip: 'unknown-session' };
    for (const request of [...this.pending.values()]) {
      if (
        request.codex &&
        !request.parallel &&
        !request.outcome &&
        request.agentId === target.id &&
        (request.hookAgentId ?? request.sessionId) === req.threadId
      )
        this.release(request, 'replaced');
    }
    if (this.size >= this.maxPending) return { skip: 'too-many' };

    const now = this.now();
    const id = `p-${now.toString(36)}-${++this.seq}-${randomBytes(9).toString('base64url')}`;
    const input = rec(req.input) ?? {};
    const view = codexToolView(req.tool, input, req.cwd);
    // Only the decisions the registry knows, in the channel's order; none = all four.
    const decisions = [...new Set(req.decisions.filter((decision) => CODEX_DECISIONS.includes(decision)))];
    const info: PermissionRequestInfo = {
      id,
      provider: 'codex',
      mode: 'parallel',
      decisions: decisions.length ? decisions : [...CODEX_DECISIONS],
      tool: req.tool,
      title: view.title,
      text: view.text,
      icon: view.icon,
      createdAt: now,
      expiresAt: NO_EXPIRY,
    };
    if (view.input) info.input = view.input;
    if (view.inputKind) info.inputKind = view.inputKind;
    this.pending.set(id, {
      info,
      codex: true,
      agentId: target.id,
      sessionId: req.threadId,
      signature: '',
      lastScanAt: 0,
      waiters: new Set(),
      idleSince: now,
      parallel: { key: req.key },
    });
    this.byKey.set(req.key, id);

    // Reason from the app-server: masked BEFORE being cut.
    const reason = req.reason?.trim() ? truncate(maskSecrets(req.reason.trim()), REASON_MAX) : '';
    this.opts.office.addActivity(
      target.id,
      {
        id: `${target.id}#perm:${id}`,
        at: now,
        kind: 'wait',
        icon: '🔐',
        text: truncate(tr('Pede permissão: {0}', [view.text]), 46),
        detail: reason ? `${view.title} — ${reason}` : view.title,
        tool: 'PermissionRequest',
      },
      false,
    );
    this.opts.office.noticePermission(target.id, view.text);
    this.opts.office.markDirty();
    return { id };
  }

  /** The request was answered somewhere else (terminal) or cancelled: the card closes. */
  resolveParallel(key: string): void {
    const id = this.byKey.get(key);
    const request = id === undefined ? undefined : this.pending.get(id);
    if (request && !request.outcome) this.release(request, 'answered');
    else this.byKey.delete(key);
  }

  /** Full detail of an open request (with the arguments), or undefined. */
  detail(id: string): PermissionRequestInfo | undefined {
    const request = this.pending.get(id);
    if (request && !request.outcome) return { ...request.info, ...this.queueOf(request) };
    return this.opts.demoDetail?.(id);
  }

  /**
   * Oldest request of each agent (without `input`, which only comes out through the detail), with how many wait after
   * it. This is what Office puts in the snapshot.
   */
  snapshot(): Map<string, PermissionRequestInfo> {
    const out = new Map<string, PermissionRequestInfo>();
    const counts = new Map<string, number>();
    for (const request of this.pending.values()) {
      if (request.outcome) continue;
      counts.set(request.agentId, (counts.get(request.agentId) ?? 0) + 1);
      if (out.has(request.agentId)) continue;
      const { input: _input, inputKind: _kind, ...info } = request.info;
      out.set(request.agentId, info);
    }
    for (const [agentId, info] of out) {
      const remaining = (counts.get(agentId) ?? 1) - 1;
      if (remaining > 0) info.queued = remaining;
    }
    return out;
  }

  /**
   * Waits for the decision on a request for up to `timeoutMs`. undefined = unknown id (the hook gives up). `cancel`
   * turns the wait off (connection closed). A decision already taken comes back right away.
   */
  wait(id: string, timeoutMs: number): { result: Promise<WaitResult>; cancel: () => void } | undefined {
    const request = this.pending.get(id);
    if (!request) return undefined;
    if (request.outcome) {
      const outcome = request.outcome;
      // Delivered: no need to keep it any more.
      this.pending.delete(id);
      return { result: Promise.resolve(outcome), cancel: () => {} };
    }
    let waiter: Waiter | undefined;
    const result = new Promise<WaitResult>((done) => {
      const timer = setTimeout(
        () => this.dropWaiter(request, waiter!, { status: 'pending' }),
        Math.max(0, Math.min(timeoutMs, WAIT_MAX_MS)),
      );
      timer.unref?.();
      waiter = { done, timer };
      request.waiters.add(waiter);
    });
    return { result, cancel: () => waiter && this.dropWaiter(request, waiter) };
  }

  /**
   * Decision from the page. A demo request goes to `demoDecide` (with the same rules for questions and for the 'parallel'
   * mode). A Promise only on a real 'parallel' request: the decision goes to the app-server (ParallelSink.decide).
   */
  decide(id: string, decision: PermissionDecision): DecideResult | Promise<DecideResult> {
    const request = this.pending.get(id);
    if (!request) {
      const demo = this.opts.demoDetail?.(id);
      const choice = demo?.mode === 'parallel' ? parallelChoice(demo, decision) : undefined;
      if (choice === 'unsupported' || choice === 'invalid-answer') return choice;
      if (demo && unsupportedByCodex(demo, decision)) return 'unsupported';
      if (demo && (wrongKind(demo, decision) || (decision.behavior === 'answer' && !checkAnswers(demo.questions ?? [], decision.answers))))
        return 'invalid-answer';
      return this.opts.demoDecide?.(id, decision) ? 'ok' : 'not-found';
    }
    if (request.outcome) return 'conflict';
    if (request.parallel) return this.decideParallel(request, request.parallel, decision);
    // Codex hook with the deadline passed: it already gave up (it does not wait again) and the terminal asks for approval;
    // the decision would not reach anyone. It counts as an expired request (the card closes in the grace period). The
    // Claude Code hook may wait again: nothing changes there.
    if (request.codex && this.now() > request.info.expiresAt) return 'not-found';
    if (unsupportedByCodex(request.info, decision)) return 'unsupported';
    if (decision.forSession) return 'invalid';
    if (decision.suggestion !== undefined && !request.info.suggestions?.some((suggestion) => suggestion.index === decision.suggestion))
      return 'invalid';
    if (decision.behavior === 'terminal') {
      this.release(request, 'terminal');
      return 'ok';
    }
    if (wrongKind(request.info, decision)) return 'invalid-answer';
    if (decision.behavior === 'answer') return this.answer(request, decision.answers);
    const outcome: WaitResult = { status: 'decided', behavior: decision.behavior };
    if (decision.message) outcome.message = decision.message;
    if (decision.interrupt) outcome.interrupt = true;
    if (decision.suggestion !== undefined) outcome.suggestion = decision.suggestion;
    this.resolve(request, outcome);
    const now = this.now();
    const act: Activity =
      decision.behavior === 'allow'
        ? {
            id: `${request.agentId}#perm-ok:${id}`,
            at: now,
            kind: 'other',
            icon: '✅',
            text: decision.suggestion !== undefined ? tr('Aprovado no Crew (sempre permitir)') : tr('Aprovado no Crew'),
            detail: request.info.title,
            tool: 'PermissionRequest',
          }
        : {
            id: `${request.agentId}#perm-no:${id}`,
            at: now,
            kind: 'wait',
            icon: '🚫',
            text: tr('Recusado no Crew'),
            detail: decision.message ? `${request.info.title} — ${decision.message}` : request.info.title,
            tool: 'PermissionRequest',
          };
    this.opts.office.addActivity(request.agentId, act, false);
    return 'ok';
  }

  /**
   * Answers to the questions of an AskUserQuestion: each question shown answered exactly once, with its options, also checked
   * against the ORIGINAL format (it is by position that the hook finds the texts).
   */
  private answer(request: Pending, raw: PermissionAnswer[] | undefined): DecideResult {
    const questions = request.info.questions ?? [];
    const answers = checkAnswers(questions, raw);
    if (!answers || answers.some((item) => !fitsFormat(request.askFormat?.[item.question], item))) return 'invalid-answer';
    this.resolve(request, { status: 'decided', behavior: 'answer', answers });
    const act: Activity = {
      id: `${request.agentId}#perm-answer:${request.info.id}`,
      at: this.now(),
      kind: 'other',
      icon: '💬',
      text: tr('Respondido no Crew'),
      detail: answerSummary(questions, answers),
      tool: 'PermissionRequest',
    };
    this.opts.office.addActivity(request.agentId, act, false);
    return 'ok';
  }

  /** Clock: expiry, orphans, agent that left, answer in the terminal and cleanup of the delivered decisions. */
  tick(): void {
    const now = this.now();
    this.unwatchedSince = this.opts.viewers() > 0 ? null : (this.unwatchedSince ?? now);
    const unwatched = this.unwatchedSince !== null && now - this.unwatchedSince >= UNWATCHED_MS;
    for (const [id, request] of this.pending) {
      if (request.outcome) {
        if (now - (request.resolvedAt ?? now) >= this.resolvedKeepMs) this.pending.delete(id);
        continue;
      }
      if (request.parallel) {
        // Parallel channel: no deadline and no hook waiting (no expiry or orphan handling). Decided here, and without the
        // serverRequest/resolved after RESOLVED_KEEP_MS: the app-server already has the answer, the card closes.
        if (!present(this.opts.office.get(request.agentId))) this.release(request, 'gone');
        else if (request.parallel.sentAt !== undefined && now - request.parallel.sentAt >= this.resolvedKeepMs)
          this.release(request, 'answered');
        continue;
      }
      if (now >= request.info.expiresAt + EXPIRY_GRACE_MS) this.release(request, 'expired');
      else if (!request.waiters.size && now - request.idleSince >= this.orphanMs) this.release(request, 'orphan');
      else if (!present(this.opts.office.get(request.agentId))) this.release(request, 'gone');
      else if (unwatched && request.info.expiresAt - request.info.createdAt > DEFAULT_TIMEOUT_MS) this.release(request, 'unwatched');
      // In Codex the terminal only asks for approval after the hook ends: there is no answer given there to look for.
      else if (request.codex) continue;
      else if (now - request.lastScanAt >= SCAN_EVERY_MS && this.answeredInTerminal(request, now)) this.release(request, 'answered');
      else if (this.leftWaiting(request, now)) this.release(request, 'answered');
    }
  }

  // ---------------------------------------------------------------- internal

  /** The agent has an open parallel channel request. */
  private openParallelOf(agentId: string): boolean {
    for (const request of this.pending.values()) if (request.parallel && !request.outcome && request.agentId === agentId) return true;
    return false;
  }

  /**
   * Decision on a 'parallel' request. 'terminal' only closes the card (the request stays in the terminal); the others go to the
   * app-server, once only. 'ok' = the app-server received it (the card waits for resolveParallel, because the answer may have
   * lost the race); 'gone' = already answered or cancelled there (the card closes); 'unavailable' or error = did not go out.
   */
  private decideParallel(request: Pending, par: ParallelState, decision: PermissionDecision): DecideResult | Promise<DecideResult> {
    const choice = parallelChoice(request.info, decision);
    if (choice === 'terminal') {
      this.release(request, 'terminal');
      return 'ok';
    }
    if (choice === 'unsupported' || choice === 'invalid-answer') return choice;
    if (par.sent) return 'conflict';
    const sink = this.sink;
    if (!sink) return 'unavailable';
    par.sent = choice;
    return new Promise<'ok' | 'gone' | 'unavailable'>((done) => done(sink.decide(par.key, choice)))
      .catch((err: unknown): 'unavailable' => {
        log.warnOnce(
          `permissions-sink:${errMsg(err)}`,
          tr('Pedidos de permissão: o canal paralelo falhou ao repassar a decisão ({0}).', [errMsg(err)]),
        );
        return 'unavailable';
      })
      .then((sinkResult): DecideResult => {
        if (sinkResult === 'unavailable') {
          delete par.sent;
          return 'unavailable';
        }
        if (sinkResult === 'gone') {
          if (!request.outcome) this.release(request, 'answered');
          return 'not-found';
        }
        const now = this.now();
        par.sentAt = now;
        const accepted = choice === 'accept' || choice === 'acceptForSession';
        this.opts.office.addActivity(
          request.agentId,
          {
            id: `${request.agentId}#perm-${accepted ? 'ok' : 'no'}:${request.info.id}`,
            at: now,
            kind: accepted ? 'other' : 'wait',
            icon: accepted ? '✅' : '🚫',
            text: PARALLEL_DONE[choice],
            detail: request.info.title,
            tool: 'PermissionRequest',
          },
          false,
        );
        this.opts.office.markDirty();
        return 'ok';
      });
  }

  private resolveAgent(sessionId: string, agentId?: string, agentType?: string): { id: string; subagent?: string } | undefined {
    const office = this.opts.office;
    if (agentId) {
      const subId = `${sessionId}:${agentId}`;
      const sub = office.get(subId);
      if (present(sub) && sub.provider !== 'codex') return { id: subId };
    }
    const main = office
      .list()
      .find((agent) => agent.kind === 'main' && agent.provider !== 'codex' && agent.sessionId === sessionId && agent.status !== 'offline');
    if (!main) return undefined;
    return agentId ? { id: main.id, subagent: agentType ?? tr('subagente') } : { id: main.id };
  }

  /**
   * Codex agent of a request: the one of the thread `agent_id ?? session_id` (the subagent has its own thread; the main one is
   * the root thread). The account only breaks ties (thread ids are UUIDs). A subagent that Crew does not show: the request goes
   * to the main one, with its type.
   */
  private resolveCodexAgent(
    sessionId: string,
    agentId: string | undefined,
    agentType: string | undefined,
    account: string | undefined,
  ): { id: string; subagent?: string } | undefined {
    const find = (thread: string): AgentInfo | undefined => {
      const found = this.opts.office.list().filter((agent) => agent.provider === 'codex' && agent.sessionId === thread && present(agent));
      return found.find((agent) => agent.account === account) ?? found[0];
    };
    const sub = agentId && agentId !== sessionId ? agentId : undefined;
    const own = sub ? find(sub) : undefined;
    if (own) return { id: own.id };
    const main = find(sessionId);
    if (!main) return undefined;
    return sub ? { id: main.id, subagent: agentType ?? tr('subagente') } : { id: main.id };
  }

  private queueOf(request: Pending): { queued?: number } {
    // By arrival order (the Map's), not by createdAt: two requests in the same millisecond would tie and each would count
    // the other as "behind it".
    let count = 0;
    let after = false;
    for (const other of this.pending.values()) {
      if (other === request) after = true;
      else if (after && !other.outcome && other.agentId === request.agentId) count++;
    }
    return count ? { queued: count } : {};
  }

  /** The call's tool_result showed up in the transcript (answered in the terminal)? Never throws. */
  private answeredInTerminal(request: Pending, now: number): boolean {
    request.lastScanAt = now;
    // Subagent that the Crew does not follow (request shown on the main agent): its transcript is not known and the main
    // one does not have the call; expiry and orphan remain.
    if (request.hookAgentId && request.agentId !== `${request.sessionId}:${request.hookAgentId}`) return false;
    const path = this.opts.transcriptPathOf?.(request.agentId);
    if (!path) return false;
    try {
      const scan = scanToolCall(path, {
        tool: request.info.tool,
        signature: request.signature,
        knownId: request.toolUseId,
        createdAt: request.info.createdAt,
      });
      if (scan.toolUseId) request.toolUseId = scan.toolUseId;
      return scan.answered;
    } catch {
      return false;
    }
  }

  /**
   * Plan B for the answer in the terminal, only for requests of the main agent whose call was not found in the
   * transcript: the session registry showed the dialog open ('waiting') and then stopped showing it for LEFT_WAITING_MS.
   * (With the call found, only the tool_result counts: consecutive requests from the same agent pass through 'busy'
   * between one dialog and the next.)
   */
  private leftWaiting(request: Pending, now: number): boolean {
    if (request.hookAgentId || request.toolUseId) return false;
    const agent = this.opts.office.get(request.agentId);
    if (agent?.kind !== 'main') return false;
    if (agent.status === 'waiting') {
      request.sawWaiting = true;
      delete request.notWaitingSince;
      return false;
    }
    if (!request.sawWaiting) return false;
    request.notWaitingSince ??= now;
    return now - request.notWaitingSince >= LEFT_WAITING_MS;
  }

  private dropWaiter(request: Pending, waiter: Waiter, result?: WaitResult): void {
    if (!request.waiters.delete(waiter)) return;
    clearTimeout(waiter.timer);
    if (!request.waiters.size) request.idleSince = this.now();
    if (result) waiter.done(result);
  }

  private resolve(request: Pending, outcome: Exclude<WaitResult, { status: 'pending' }>): void {
    request.outcome = outcome;
    request.resolvedAt = this.now();
    const delivered = request.waiters.size > 0;
    for (const waiter of [...request.waiters]) this.dropWaiter(request, waiter, outcome);
    // Delivered to whoever was waiting: gone already; otherwise it stays stored until the hook comes back (or RESOLVED_KEEP_MS).
    // 'parallel' request: no hook comes to collect it, it goes right away, and the key is freed (the app-server reuses the requestId).
    if (delivered || request.parallel) this.pending.delete(request.info.id);
    if (request.parallel && this.byKey.get(request.parallel.key) === request.info.id) this.byKey.delete(request.parallel.key);
    this.opts.office.markDirty();
  }

  private release(request: Pending, reason: ReleaseReason): void {
    this.resolve(request, { status: 'released', reason });
  }
}
