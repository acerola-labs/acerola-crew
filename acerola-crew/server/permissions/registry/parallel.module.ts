// Codex parallel channel (TUI attached to the daemon): the requests that come from the app-server and the decisions that go back to it.
//
// Codex parallel channel (TUI attached to the daemon, server/sources/codex/appserver/service.ts): the request comes in
// through registerParallel in 'parallel' mode, with no deadline and no hook waiting; the first answer counts (office or
// terminal). The office's decision goes to the app-server (ParallelSink.decide) and the card only closes with
// resolveParallel (serverRequest/resolved: the answer may have lost the race), with the agent leaving, or, decided
// here, after RESOLVED_KEEP_MS without confirmation. On a thread served by the channel, the Codex hook gets
// {skip: 'parallel'} and exits without deciding; if it arrived first (race), registerParallel for the same thread
// releases it.
import { tr } from '../../../shared/i18n.module';
import type { CodexDecision, PermissionDecision } from '../../../shared/types.type';
import { errMsg, log } from '../../log.module';
import { codexToolView } from '../codex.util';
import { parallelChoice, rec } from '../registry-parse.module';
import { askedActivity, parallelDecidedActivity } from './activity.util';
import { resolveCodexAgent } from './agents.util';
import { maskedReason, parallelRequestInfo } from './info.util';
import type { RequestStore } from './store.module';
import type { DecideResult, OfficeLike, ParallelRequestInput, ParallelSink, ParallelState, Pending, SkipReason } from './types.type';

/** What the channel answers from the app-server when a decision is passed on. */
type SinkResult = 'ok' | 'gone' | 'unavailable';

/** The 'parallel' requests of the registry: registers them and passes the office's decisions on to the app-server. */
export class ParallelChannel {
  private sink: ParallelSink | undefined;

  constructor(
    private readonly store: RequestStore,
    private readonly office: OfficeLike,
    private readonly now: () => number,
    private readonly maxPending: number,
  ) {}

  /** The app-server channel (CodexAppServerService); undefined = off. */
  setSink(sink: ParallelSink | undefined): void {
    this.sink = sink;
  }

  /** The thread is served by the channel (a Codex hook for it must exit without deciding). */
  owns(account: string, threadId: string): boolean {
    return this.sink?.owns(account, threadId) ?? false;
  }

  /** The agent has an open parallel channel request. */
  hasOpenRequestOf(agentId: string): boolean {
    for (const request of this.store.pending.values()) if (request.parallel && !request.outcome && request.agentId === agentId) return true;
    return false;
  }

  /** Releases the Codex hook requests of this thread and agent that are still waiting (the 'parallel' request replaces them). */
  private releaseHookRequestsOf(agentId: string, threadId: string): void {
    for (const request of [...this.store.pending.values()]) {
      const sameThread = request.agentId === agentId && (request.hookAgentId ?? request.sessionId) === threadId;
      if (request.codex && !request.parallel && !request.outcome && sameThread) this.store.release(request, 'replaced');
    }
  }

  /**
   * Approval request from Codex's parallel channel ('parallel'): it comes in even without an open page (nothing waits) and
   * without a deadline. The same open `key` returns the same id (thread/resume and each reconnection resend the pending ones).
   * The agent is the thread's (the account breaks ties). Codex hook requests waiting on that thread and that agent (race)
   * are released: the hook exits without deciding and there is only one card.
   */
  register(req: ParallelRequestInput): { id: string } | { skip: SkipReason } {
    const known = this.store.idOfKey(req.key);
    if (known !== undefined) return { id: known };
    const target = resolveCodexAgent(this.office, { sessionId: req.threadId, account: req.account });
    if (!target) return { skip: 'unknown-session' };
    this.releaseHookRequestsOf(target.id, req.threadId);
    if (this.store.size >= this.maxPending) return { skip: 'too-many' };

    const now = this.now();
    const id = this.store.newId(now);
    const view = codexToolView(req.tool, rec(req.input) ?? {}, req.cwd);
    const info = parallelRequestInfo(id, now, req, view);
    this.store.pending.set(id, {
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
    this.store.bindKey(req.key, id);
    this.office.addActivity(target.id, askedActivity(target.id, info, maskedReason(req.reason)), false);
    this.office.noticePermission(target.id, view.text);
    this.office.markDirty();
    return { id };
  }

  /** The request was answered somewhere else (terminal) or cancelled: the card closes. */
  resolve(key: string): void {
    const id = this.store.idOfKey(key);
    const request = id === undefined ? undefined : this.store.pending.get(id);
    if (request && !request.outcome) this.store.release(request, 'answered');
    else this.store.unbindKey(key);
  }

  /**
   * Decision on a 'parallel' request. 'terminal' only closes the card (the request stays in the terminal); the others go to the
   * app-server, once only. 'ok' = the app-server received it (the card waits for resolveParallel, because the answer may have
   * lost the race); 'gone' = already answered or cancelled there (the card closes); 'unavailable' or error = did not go out.
   */
  decide(request: Pending, par: ParallelState, decision: PermissionDecision): DecideResult | Promise<DecideResult> {
    const choice = parallelChoice(request.info, decision);
    if (choice === 'terminal') {
      this.store.release(request, 'terminal');
      return 'ok';
    }
    if (choice === 'unsupported' || choice === 'invalid-answer') return choice;
    if (par.sent) return 'conflict';
    const sink = this.sink;
    if (!sink) return 'unavailable';
    par.sent = choice;
    return new Promise<SinkResult>((done) => done(sink.decide(par.key, choice)))
      .catch((err: unknown): 'unavailable' => {
        log.warnOnce(
          `permissions-sink:${errMsg(err)}`,
          tr('Pedidos de permissão: o canal paralelo falhou ao repassar a decisão ({0}).', [errMsg(err)]),
        );
        return 'unavailable';
      })
      .then((sinkResult) => this.afterSink({ request, par, choice, sinkResult }));
  }

  /** What the app-server answered to the decision: not delivered, already answered there, or delivered (the card waits for it). */
  private afterSink({
    request,
    par,
    choice,
    sinkResult,
  }: {
    request: Pending;
    par: ParallelState;
    choice: CodexDecision;
    sinkResult: SinkResult;
  }): DecideResult {
    if (sinkResult === 'unavailable') {
      delete par.sent;
      return 'unavailable';
    }
    if (sinkResult === 'gone') {
      if (!request.outcome) this.store.release(request, 'answered');
      return 'not-found';
    }
    const now = this.now();
    par.sentAt = now;
    this.office.addActivity(request.agentId, parallelDecidedActivity(request, choice, now), false);
    this.office.markDirty();
    return 'ok';
  }
}
