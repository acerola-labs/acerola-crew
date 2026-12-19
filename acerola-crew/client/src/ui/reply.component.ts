// Reply box for an end-of-turn question (AgentInfo.reply): the recap, the question and the buttons the agent offered.
// Clicking sends the button text through the message box (ui/composer.component.ts), as if you had typed it — it is
// not a permission request (ui/permission.component.ts), the session is not stuck waiting.
// It shows at the bottom of the terminal and in the agent drawer, always right above the message box, which shows the delivery.
// An action of the Claude Code app itself (commit, open PR...) becomes a disabled button: it can only be done there.
import type { Activity, AgentInfo, PendingReply, ReplyOption } from '../../../shared/types.type';
import type { MessageComposer } from './composer/composer.component';
import { h, setAttr, setHidden, setText, setTitle } from './dom.component';
import { tr } from '../../../shared/i18n.module';

/** Where the reply box is placed. */
type ReplyVariant = 'drawer' | 'terminal';

/** The question is valid while the session is in the office: once it ended, there is nobody to answer. */
export function pendingReply(agent: AgentInfo | undefined): PendingReply | undefined {
  if (!agent || agent.kind !== 'main' || agent.status === 'offline' || agent.status === 'done') return undefined;
  return agent.reply;
}

/**
 * The question as an activity line ("❓ Commit this change?"), so the sidebar shows what the agent is waiting for
 * instead of the last thing it did ("Writing the answer"). Only once the turn is over.
 */
export function replyActivity(agent: AgentInfo | undefined): Activity | undefined {
  const reply = agent?.status === 'idle' ? pendingReply(agent) : undefined;
  if (!reply) return undefined;
  return { id: reply.id, kind: 'ask', icon: '❓', text: reply.ask, at: reply.at, ...(reply.recap ? { detail: reply.recap } : {}) };
}

/** Text the button sends to the session: the tool's own or, without it, the label itself (as the app does). */
export function replyText(option: ReplyOption): string {
  return option.message ?? option.label;
}

/** Card with the agent's question and its answer buttons. */
export class ReplyCard {
  readonly el: HTMLElement;
  private recapEl: HTMLElement;
  private askEl: HTMLElement;
  private optionsEl: HTMLElement;
  private noteEl: HTMLElement;
  /** What is on screen ("<agent>|<question>"): when it changes, the buttons are rebuilt. */
  private shown = '';
  /** Question already answered from here (the buttons go away until another comes). */
  private answered = '';

  constructor(
    private invalidate: () => void,
    private composer: MessageComposer,
    variant: ReplyVariant,
  ) {
    this.recapEl = h('p', { class: 'ui-reply__recap' });
    this.askEl = h('p', { class: 'ui-reply__ask' });
    this.optionsEl = h('div', { class: 'ui-reply__opts' });
    this.noteEl = h('p', { class: 'ui-reply__note', hidden: true });
    this.el = h(
      'div',
      { class: `ui-reply ui-reply--${variant}`, hidden: true, role: 'group', attrs: { 'aria-label': tr('Pergunta do agente') } },
      this.recapEl,
      this.askEl,
      this.optionsEl,
      this.noteEl,
    );
  }

  /** Redraws the card for the agent's pending question (hides it when there is none). */
  render(agent: AgentInfo | undefined): void {
    const reply = pendingReply(agent);
    setHidden(this.el, !reply);
    if (!reply || !agent) {
      this.shown = '';
      return;
    }
    const key = `${agent.id}|${reply.id}`;
    if (key !== this.shown) this.showQuestion(key, reply);
    const answered = this.answered === key;
    // Without the messages plugin (or outside local access) the buttons send nothing: the message box right below
    // already says why, so here it is enough to dim them.
    const ready = this.composer.ready && !answered;
    for (const button of this.optionsEl.children) this.setEnabled(button as HTMLButtonElement, ready);
    setHidden(this.optionsEl, answered);
    setText(this.noteEl, answered ? tr('Resposta enviada.') : '');
    setHidden(this.noteEl, !answered);
  }

  /** Fills the recap, the question and the buttons for a new question. */
  private showQuestion(key: string, reply: PendingReply): void {
    this.shown = key;
    setText(this.recapEl, reply.recap ?? '');
    setHidden(this.recapEl, !reply.recap);
    setText(this.askEl, reply.ask);
    this.optionsEl.replaceChildren(...reply.options.map((option, index) => this.button(option, index === 0)));
  }

  private button(option: ReplyOption, recommended: boolean): HTMLButtonElement {
    const appAction = option.appAction;
    // aria-disabled (not disabled): the button stays focusable and the hint explaining why shows on hover.
    const button = h('button', {
      class: `ui-btn ui-btn--sm${recommended && !appAction ? ' is-on' : ''}`,
      type: 'button',
      text: option.label,
    });
    if (appAction) {
      button.dataset.app = appAction;
      setTitle(button, tr('“{0}” é do Claude Code; por aqui dá para responder com texto.', [option.label]));
      this.setEnabled(button, false);
      return button;
    }
    const text = replyText(option);
    setTitle(button, tr('Responder “{0}” — vai para a sessão como se você tivesse digitado', [text]));
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-disabled') === 'true' || !this.composer.sendText(text)) return;
      this.answered = this.shown;
      this.invalidate();
    });
    return button;
  }

  private setEnabled(button: HTMLButtonElement, enabled: boolean): void {
    const enabledNow = enabled && !button.dataset.app;
    setAttr(button, 'aria-disabled', enabledNow ? null : 'true');
    button.classList.toggle('is-disabled', !enabledNow);
  }
}
