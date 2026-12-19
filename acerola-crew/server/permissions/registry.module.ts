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
// The Codex parallel channel (TUI attached to the daemon) lives in registry/parallel.module.ts.
import { describeTool, truncate } from '../../shared/activity/activity.module';
import { answerSummary, checkAnswers } from '../../shared/answers.module';
import { tr } from '../../shared/i18n.module';
import type { PermissionAnswer, PermissionDecision, PermissionRequestInfo, PlainExplanation } from '../../shared/types.type';
import { errMsg, log } from '../log.module';
import { toolView } from '../sources/terminal.module';
import { codexToolView } from './codex.util';
import { answeredActivity, askedActivity, questionActivity, verdictActivity } from './registry/activity.util';
import { resolveAgent, resolveCodexAgent, type AgentTarget } from './registry/agents.util';
import { demoVerdict, hookDecisionError } from './registry/decision.util';
import { releaseReasonOf } from './registry/expiry.module';
import {
  hookPending,
  hookRequestInfo,
  isPartialQuestion,
  plainExplanation,
  type HookRequest,
  type RequestKind,
} from './registry/info.util';
import { EXPIRY_GRACE_MS, MAX_PENDING, ORPHAN_MS, RESOLVED_KEEP_MS, UNWATCHED_MS } from './registry/limits.data';
import { ParallelChannel } from './registry/parallel.module';
import { oldestPerAgent, queuedBehind } from './registry/queue.util';
import { RequestStore, type WaitHandle } from './registry/store.module';
import type {
  DecideResult,
  ParallelRequestInput,
  ParallelSink,
  Pending,
  RegisterResult,
  RegistryOptions,
  SkipReason,
  WaitResult,
} from './registry/types.type';
import { fitsFormat, isQuestion, parseHookInput, wrongKind } from './registry-parse.module';

export {
  applyPermission,
  DEFAULT_TIMEOUT_MS,
  InvalidRequest,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  parseDecision,
  pickSuggestions,
} from './registry-parse.module';
export * from './registry/limits.data';
export type * from './registry/types.type';

/** Holds the pending permission requests: accepts them from the hook, shows them in the office and delivers the decisions back. */
export class PermissionRegistry {
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;
  private readonly orphanMs: number;
  private readonly resolvedKeepMs: number;
  private readonly maxPending: number;
  private readonly store: RequestStore;
  private readonly channel: ParallelChannel;
  /** Since when there is no page answering (null = there is one). */
  private unwatchedSince: number | null = null;

  constructor(private readonly opts: RegistryOptions) {
    this.now = opts.now ?? Date.now;
    this.orphanMs = opts.orphanMs ?? ORPHAN_MS;
    this.resolvedKeepMs = opts.resolvedKeepMs ?? RESOLVED_KEEP_MS;
    this.maxPending = opts.maxPending ?? MAX_PENDING;
    this.store = new RequestStore(() => this.now(), opts.office);
    this.channel = new ParallelChannel(this.store, opts.office, () => this.now(), this.maxPending);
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
    this.channel.setSink(sink);
  }

  /** Stops the clock and releases whoever is waiting (the hook exits without deciding). */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const request of this.store.pending.values()) if (!request.outcome) this.store.release(request, 'shutdown');
  }

  /** Open requests (without a decision). */
  get size(): number {
    return this.store.size;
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
    const admitted = this.admit(req, { codex, ask, questions });
    if ('skip' in admitted) return admitted;
    const { target } = admitted;

    const now = this.now();
    const id = this.store.newId(now);
    // Codex: title, summary and arguments by its tool names (permissions/codex.ts).
    const view = 'title' in desc ? desc : toolView(req.tool, req.input, req.cwd);
    const info = hookRequestInfo({ id, now, req, desc, view, target, codex, questions, ask });
    // Plain-language explanation: what, where and the risk (shared/explain.ts). Not for questions.
    const plain = ask ? undefined : plainExplanation(this.opts, req, target.id);
    if (plain) info.plain = plain;

    const request = hookPending(info, req, { agentId: target.id, now, ask });
    this.store.pending.set(id, request);
    this.announce(target, info);
    if (info.plain && this.opts.refine) this.refine(request, info.plain);
    return { id, expiresAt: info.expiresAt + EXPIRY_GRACE_MS };
  }

  /** The checks before a hook request is accepted, in order: the agent it belongs to, or why it is skipped. */
  private admit(req: HookRequest, kind: RequestKind): { target: AgentTarget } | { skip: SkipReason } {
    if (isPartialQuestion(req, kind)) return { skip: 'unsupported-tool' };
    const account = this.hookAccount(req, kind.codex);
    // Codex thread served by the parallel channel (the call's: the subagent has its own): the request comes through the
    // app-server, the hook exits without deciding.
    if (kind.codex && this.servedByChannel(req, account)) return { skip: 'parallel' };
    // Nobody to see it: the request is not diverted from the terminal.
    if (this.opts.viewers() <= 0) return { skip: 'no-viewers' };
    const target = this.findTarget(req, kind.codex, account);
    if (!target) return { skip: 'unknown-session' };
    // One card only: the agent already has a parallel channel request (the channel serves this session).
    if (kind.codex && this.channel.hasOpenRequestOf(target.id)) return { skip: 'parallel' };
    if (this.store.size >= this.maxPending) return { skip: 'too-many' };
    return { target };
  }

  /** The Codex account of a hook request (the CODEX_HOME folder may know it better than the hook); undefined for Claude Code. */
  private hookAccount(req: HookRequest, codex: boolean): string | undefined {
    return codex ? (this.opts.codexAccount?.(req.account, req.codexHome) ?? req.account) : undefined;
  }

  /** The thread of the request (the subagent's own, or the root one) is served by the parallel channel. */
  private servedByChannel(req: HookRequest, account: string | undefined): boolean {
    return this.channel.owns(account ?? '', req.agentId ?? req.sessionId);
  }

  /** The agent of the office the request belongs to. */
  private findTarget(req: HookRequest, codex: boolean, account: string | undefined): AgentTarget | undefined {
    const lookup = { sessionId: req.sessionId, agentId: req.agentId, agentType: req.agentType, account };
    return codex ? resolveCodexAgent(this.opts.office, lookup) : resolveAgent(this.opts.office, lookup);
  }

  /** Shows the new request in the feed and warns the user. */
  private announce(target: AgentTarget, info: PermissionRequestInfo): void {
    const office = this.opts.office;
    const subagentSuffix = target.subagent ? tr(' (subagente {0})', [target.subagent]) : '';
    const first = info.questions?.[0]?.question;
    if (first) {
      office.addActivity(target.id, questionActivity(target.id, info, first), false);
      office.noticePermission(target.id, `${truncate(first, 120)}${subagentSuffix}`, 'question');
    } else {
      office.addActivity(target.id, askedActivity(target.id, info), false);
      office.noticePermission(target.id, `${info.text}${subagentSuffix}`);
    }
    office.markDirty();
  }

  /** Replaces the `what` of the explanation with the refined one when it arrives, if the request is still open. Never throws. */
  private refine(request: Pending, plain: PlainExplanation): void {
    this.opts.refine!(request.info, plain)
      .then((what) => {
        if (!what || request.outcome || !this.store.pending.has(request.info.id)) return;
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

  /** Approval request from Codex's parallel channel: see ParallelChannel.register. */
  registerParallel(req: ParallelRequestInput): { id: string } | { skip: SkipReason } {
    return this.channel.register(req);
  }

  /** The request was answered somewhere else (terminal) or cancelled: the card closes. */
  resolveParallel(key: string): void {
    this.channel.resolve(key);
  }

  /** Full detail of an open request (with the arguments), or undefined. */
  detail(id: string): PermissionRequestInfo | undefined {
    const request = this.store.pending.get(id);
    if (request && !request.outcome) return { ...request.info, ...queuedBehind(this.store.pending.values(), request) };
    return this.opts.demoDetail?.(id);
  }

  /** Oldest request of each agent (without `input`), with how many wait after it. This is what Office puts in the snapshot. */
  snapshot(): Map<string, PermissionRequestInfo> {
    return oldestPerAgent(this.store.pending.values());
  }

  /** Waits for the decision on a request for up to `timeoutMs` (see RequestStore.wait). */
  wait(id: string, timeoutMs: number): WaitHandle | undefined {
    return this.store.wait(id, timeoutMs);
  }

  /**
   * Decision from the page. A demo request goes to `demoDecide` (with the same rules for questions and for the 'parallel'
   * mode). A Promise only on a real 'parallel' request: the decision goes to the app-server (ParallelSink.decide).
   */
  decide(id: string, decision: PermissionDecision): DecideResult | Promise<DecideResult> {
    const request = this.store.pending.get(id);
    if (!request) return demoVerdict(this.opts.demoDetail?.(id), decision) ?? (this.opts.demoDecide?.(id, decision) ? 'ok' : 'not-found');
    if (request.outcome) return 'conflict';
    if (request.parallel) return this.channel.decide(request, request.parallel, decision);
    const refused = hookDecisionError(request, decision, () => this.now());
    if (refused) return refused;
    if (decision.behavior === 'terminal') {
      this.store.release(request, 'terminal');
      return 'ok';
    }
    if (wrongKind(request.info, decision)) return 'invalid-answer';
    if (decision.behavior === 'answer') return this.answer(request, decision.answers);
    return this.settle(request, decision, decision.behavior);
  }

  /** Allow or deny, taken in the office: hands the outcome to the hook and records it in the feed. */
  private settle(request: Pending, decision: PermissionDecision, verdict: 'allow' | 'deny'): DecideResult {
    const outcome: WaitResult = { status: 'decided', behavior: verdict };
    if (decision.message) outcome.message = decision.message;
    if (decision.interrupt) outcome.interrupt = true;
    if (decision.suggestion !== undefined) outcome.suggestion = decision.suggestion;
    this.store.resolve(request, outcome);
    this.opts.office.addActivity(request.agentId, verdictActivity(request, verdict, decision, this.now()), false);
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
    this.store.resolve(request, { status: 'decided', behavior: 'answer', answers });
    this.opts.office.addActivity(request.agentId, answeredActivity(request, answerSummary(questions, answers), this.now()), false);
    return 'ok';
  }

  /** Clock: expiry, orphans, agent that left, answer in the terminal and cleanup of the delivered decisions. */
  tick(): void {
    const now = this.now();
    this.unwatchedSince = this.opts.viewers() > 0 ? null : (this.unwatchedSince ?? now);
    const unwatched = this.unwatchedSince !== null && now - this.unwatchedSince >= UNWATCHED_MS;
    const context = { office: this.opts.office, now, unwatched, orphanMs: this.orphanMs, transcriptPathOf: this.opts.transcriptPathOf };
    for (const [id, request] of this.store.pending) {
      if (request.outcome) {
        if (now - (request.resolvedAt ?? now) >= this.resolvedKeepMs) this.store.pending.delete(id);
        continue;
      }
      const reason = releaseReasonOf(request, context, this.resolvedKeepMs);
      if (reason) this.store.release(request, reason);
    }
  }
}
