// Answering from the office: the permission request card in the agent drawer (Approve, Deny with a reason, "always
// allow" and Answer in the terminal) or the AskUserQuestion questions, and the shortcuts that lead to it (toast, top bar
// counter and the P key). The request arrives through the PermissionRequest hook (.claude/plugins/crew-permissoes/hooks/
// permission-hook.mjs); the dialog stays in the terminal and the first answer wins.
// Codex (`provider: 'codex'`): its hook only waits a few seconds and the terminal shows the approval only after you answer
// here or the deadline passes; no "always allow" nor "interrupt", denying asks for a reason, and it never asks questions.
// Plain-language explanation (PermissionRequestInfo.plain, shared/explain.ts): highlighted under the title with the risk
// badge; the technical name, path and command/diff are collapsed in "Technical details". Codex parallel channel (`mode: 'parallel'`): Approve, Approve for this session (if offered) and Deny (no reason), with no
// deadline nor "Answer in the terminal"; the card closes when the request is resolved elsewhere.
import { access } from '../net/access.module';
import type { AgentInfo, PermissionDecision, PermissionRequestInfo } from '../../../shared/types.type';
import type { UiContext } from './context.type';
import { h, setAttr, setHidden, setText, setTitle } from './dom.component';
import { scrollAndFocus, watchFocusRequests } from './permission-focus.module';
import { CardHead } from './permission-head.component';
import { ActionBar } from './permission-actions.component';
import { AskForm } from './permission-ask.component';
import { DenyForm } from './permission-deny.component';
import { ToolDetails } from './permission-details.component';
import { denyTitle, queueLine, techSummary, terminalTitle } from './permission-labels.util';
import {
  codexHookExpired,
  decisionDoneLabel,
  destinationLabel,
  parallelOptions,
  plainView,
  type ParallelOptions,
  type PermissionPhase,
} from './permission-model.module';
import { loadPermissionDetail, submitDecision } from './permission-send.service';
import { makeCardView, type CardView } from './permission-view.module';
import { PlainExplanation } from './permission-plain.component';
import { RuleSuggestions } from './permission-rules.component';
import { tr } from '../../../shared/i18n.module';

export {
  answerFor,
  buildAnswers,
  CODEX_PERMISSION_NOTE,
  codexHookExpired,
  destinationLabel,
  expiryText,
  isLocalHostname,
  isQuestionRequest,
  nextPermissionAgent,
  PARALLEL_NOTE,
  parallelOptions,
  permissionAgents,
  permissionOptions,
  plainView,
} from './permission-model.module';
export { focusPermission, PERMISSION_FOCUS_EVENT } from './permission-focus.module';
export type { AskChoice, ParallelOptions, PermissionOptions, PlainView } from './permission-model.module';

/**
 * "Asks permission" card (or "Question for you", for AskUserQuestion) in the agent drawer. It goes away when the
 * request is answered (here or in the terminal), expires or the agent leaves.
 */
export class PermissionCard {
  readonly el: HTMLElement;
  private id = '';
  private agentId = '';
  private phase: PermissionPhase = 'idle';
  private detailRequest = 0;
  private detail: PermissionRequestInfo | null = null;
  private pendingFocus: string | null = null;

  private readonly head = new CardHead();
  private readonly plainBlock = new PlainExplanation();
  private readonly details = new ToolDetails();
  private readonly note = h('p', { class: 'ui-perm__note', hidden: true });
  private readonly queue = h('p', { class: 'ui-perm__queue', hidden: true });
  private readonly remote = h('p', {
    class: 'ui-perm__note',
    hidden: true,
    text: tr('Para responder por aqui, abra o Crew por http://localhost (ou 127.0.0.1). Por enquanto, responda no terminal.'),
  });
  private readonly status = h('p', { class: 'ui-perm__status', role: 'status', attrs: { 'aria-live': 'polite' } });
  private readonly actions: ActionBar;
  private readonly askForm: AskForm;
  private readonly denyForm: DenyForm;
  private readonly rules: RuleSuggestions;
  /** Codex parallel-channel request (undefined = the others). */
  private parallelChannel: ParallelOptions | undefined;
  /** Codex hook request past its deadline (codexHookExpired): the buttons stay disabled. */
  private late = false;

  constructor(private readonly ctx: UiContext) {
    this.actions = new ActionBar({
      send: (decision) => void this.send(decision),
      answer: () => this.sendAnswer(),
      // Codex parallel channel: direct deny (the app-server carries no reason); the others open the form.
      deny: () => (this.parallelChannel ? void this.send({ behavior: 'deny' }) : this.toggleDeny()),
    });
    this.askForm = new AskForm({ onChange: () => this.syncAnswer(), onSubmit: () => this.sendAnswer() });
    this.denyForm = new DenyForm({
      send: (decision) => void this.send(decision),
      cancel: () => this.toggleDeny(false),
      isBusy: () => this.isBusy(),
    });
    this.rules = new RuleSuggestions((index) => void this.send({ behavior: 'allow', suggestion: index }));
    this.el = h(
      'section',
      { class: 'ui-perm', hidden: true, tabIndex: -1 },
      this.head.el,
      this.plainBlock.el,
      this.details.el,
      this.askForm.el,
      this.note,
      this.queue,
      this.remote,
      this.actions.el,
      this.rules.el,
      this.denyForm.el,
      this.status,
    );
    watchFocusRequests(ctx, (agentId) => (this.pendingFocus = agentId));
  }

  /** The card is showing (there is a request for this agent). */
  get visible(): boolean {
    return !this.el.hidden;
  }

  /** Redraws the card for the agent's pending request (hides it when there is none). */
  render(agent: AgentInfo | undefined): void {
    const request = agent?.permission;
    if (!agent || !request) {
      setHidden(this.el, true);
      this.reset('', agent?.id ?? '');
      return;
    }
    if (request.id !== this.id || agent.id !== this.agentId) this.reset(request.id, agent.id);
    setHidden(this.el, false);
    const view = this.buildView(agent, request);
    this.renderHead(view);
    this.renderBody(view);
    this.renderNotes(view);
    this.renderActions(view);
    this.renderRules(view);
    this.renderDeny(view);
    this.applyPendingFocus(agent.id);
  }

  private buildView(agent: AgentInfo, request: PermissionRequestInfo): CardView {
    const now = this.ctx.now();
    this.late = codexHookExpired(request, now);
    this.parallelChannel = parallelOptions(request);
    return makeCardView({ agent, request, now, busy: this.isBusy() });
  }

  private renderHead(view: CardView): void {
    const { request, ask, codex } = view;
    this.el.classList.toggle('is-codex', codex);
    const kind = ask ? 'ask' : 'perm';
    if (this.el.dataset.kind !== kind) {
      this.el.dataset.kind = kind;
      this.head.setKind(ask);
      setAttr(this.el, 'aria-label', ask ? tr('Pergunta do agente') : tr('Pedido de permissão'));
    }
    this.head.render(view);
    // The plain-language explanation takes the highlight; the technical summary moves into the details.
    setHidden(this.plainBlock.el, !view.plain);
    if (view.plain) this.plainBlock.render(view.plain);
    this.el.classList.toggle('has-alto', view.plain?.risk === 'alto');
    this.details.render({ request, detail: this.detail, ask, hasPlain: !!view.plain, techText: techSummary(request) });
  }

  /** Question: the form with the options takes the place of the tool title and the argument preview. */
  private renderBody(view: CardView): void {
    setHidden(this.askForm.el, !view.ask);
    if (view.ask && this.askForm.requestId !== view.request.id) this.askForm.build(view.request);
  }

  /** Notes: background subagent (Claude Code), Codex terminal that only asks after the office, or the parallel channel. */
  private renderNotes(view: CardView): void {
    const note = view.parallelChannel ? view.parallelChannel.note : view.options.note;
    setHidden(this.note, !note);
    setText(this.note, note);
    setHidden(this.queue, !view.request.queued);
    setText(this.queue, queueLine(view.request.queued));
    setHidden(this.remote, this.isLocal());
  }

  private renderActions(view: CardView): void {
    this.actions.render({
      ask: view.ask,
      busy: view.busy,
      channel: view.parallelChannel,
      denyTitle: denyTitle(view),
      terminalTitle: terminalTitle(view.codex),
    });
    this.askForm.setDisabled(view.busy);
    if (view.ask) this.syncAnswer();
  }

  private renderRules(view: CardView): void {
    const { request, options, busy, ask } = view;
    this.rules.render(options.always ? (request.suggestions ?? []) : [], { hidden: ask || !options.always || this.phase === 'deny', busy });
  }

  private renderDeny(view: CardView): void {
    setHidden(this.denyForm.el, this.phase !== 'deny');
    this.denyForm.configure(view.options, view.ask);
    // The parallel-channel denial does not open a form.
    setAttr(this.actions.deny, 'aria-expanded', view.parallelChannel ? null : String(this.phase === 'deny'));
    this.actions.deny.classList.toggle('is-on', this.phase === 'deny');
  }

  private applyPendingFocus(agentId: string): void {
    if (this.pendingFocus !== agentId) return;
    this.pendingFocus = null;
    scrollAndFocus(this.el);
  }

  private reset(id: string, agentId: string): void {
    if (id === this.id && agentId === this.agentId) return;
    this.id = id;
    this.agentId = agentId;
    this.phase = 'idle';
    this.detail = null;
    this.denyForm.reset();
    // New request: the technical details start collapsed again (open only when there is no explanation).
    this.details.reset(!!plainView(this.ctx.agent(agentId)?.permission));
    setText(this.status, '');
    this.status.classList.remove('is-error');
    this.askForm.reset();
    if (id) this.fetchDetail(agentId, id);
  }

  /** Fetches the full request (with the input) for the details. */
  private fetchDetail(agentId: string, id: string): void {
    const token = ++this.detailRequest;
    void loadPermissionDetail(this.ctx, agentId, id).then((detail) => {
      if (token !== this.detailRequest || !detail) return;
      this.detail = detail;
      this.ctx.invalidate();
    });
  }

  private toggleDeny(open = this.phase !== 'deny'): void {
    if (this.phase === 'sending' || this.phase === 'sent') return;
    this.phase = open ? 'deny' : 'idle';
    this.ctx.invalidate();
    if (open) requestAnimationFrame(() => this.denyForm.focusReason());
    else this.actions.deny.focus();
  }

  private async send(decision: PermissionDecision): Promise<void> {
    const id = this.id;
    if (!id || this.phase === 'sending' || this.phase === 'sent') return;
    this.phase = 'sending';
    this.status.classList.remove('is-error');
    setText(this.status, tr('Enviando a resposta…'));
    this.ctx.invalidate();
    const error = await submitDecision(this.ctx, id, decision);
    if (this.id !== id) return;
    this.showOutcome(decision, error);
    this.ctx.invalidate();
  }

  private showOutcome(decision: PermissionDecision, error: string | undefined): void {
    if (error) {
      this.phase = 'idle';
      this.status.classList.add('is-error');
      setText(this.status, error);
      return;
    }
    this.phase = 'sent';
    const done = decisionDoneLabel(decision);
    setText(this.status, `${done}.`);
    this.ctx.announce(`${done}: ${this.ctx.agent(this.agentId)?.name ?? tr('agente')}.`);
  }

  /** This page can answer (local port, or remote with permissions allowed; or mock mode). */
  private isLocal(): boolean {
    return this.ctx.store.mock || access().permissions;
  }

  /** Cannot answer now: sending, already answered, Codex hook deadline passed or page opened from outside the computer. */
  private isBusy(): boolean {
    return this.phase === 'sending' || this.phase === 'sent' || this.late || !this.isLocal();
  }

  /** Turns Answer on only when every question is answered. */
  private syncAnswer(): void {
    const ready = !!this.askForm.answers();
    this.actions.answer.disabled = this.isBusy() || !ready;
    setTitle(
      this.actions.answer,
      ready ? tr('Mandar as respostas ao agente') : tr('Responda todas as perguntas (no “Outro”, escreva a resposta)'),
    );
  }

  private sendAnswer(): void {
    const answers = this.askForm.answers();
    if (answers && !this.isBusy()) void this.send({ behavior: 'answer', answers });
  }
}
