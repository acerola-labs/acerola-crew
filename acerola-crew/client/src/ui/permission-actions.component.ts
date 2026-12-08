// Button row of the permission card: Approve, Approve for this session, Answer, Deny and Answer in the terminal.
import type { PermissionDecision } from '../../../shared/types.type';
import { h, setHidden, setText, setTitle } from './dom.component';
import type { ParallelOptions } from './permission-model.module';
import { tr } from '../../../shared/i18n.module';

/** What the buttons trigger. */
export interface ActionHandlers {
  /** Sends a decision to the server. */
  send(decision: PermissionDecision): void;
  /** Sends the answers of the questions form. */
  answer(): void;
  /** The Deny button was clicked (opens the form, or denies directly on the parallel channel). */
  deny(): void;
}

/** What the buttons show for one render. */
export interface ActionView {
  ask: boolean;
  busy: boolean;
  /** Parallel-channel options (undefined = the other requests). */
  channel: ParallelOptions | undefined;
  denyTitle: string;
  terminalTitle: string;
}

/** "Approve for this session" button (parallel channel only; hidden until the channel offers it). */
function sessionButton(handlers: ActionHandlers): HTMLButtonElement {
  return h(
    'button',
    {
      class: 'ui-btn ui-perm__btn ui-perm__btn--allow',
      type: 'button',
      hidden: true,
      title: tr('Aprovar agora e não perguntar de novo por pedidos iguais nesta sessão do Codex'),
      on: { click: () => handlers.send({ behavior: 'allow', forSession: true }) },
    },
    tr('✓ Aprovar nesta sessão'),
  );
}

/** "Answer in the terminal" button. */
function terminalButton(handlers: ActionHandlers): HTMLButtonElement {
  return h(
    'button',
    {
      class: 'ui-btn ui-perm__btn',
      type: 'button',
      title: tr('O Crew deixa este pedido de lado: vale o que você responder no terminal'),
      on: { click: () => handlers.send({ behavior: 'terminal' }) },
    },
    tr('Responder no terminal'),
  );
}

/** The card's action buttons. */
export class ActionBar {
  /** The row element. */
  readonly el: HTMLElement;
  /** Approve this request. */
  readonly approve: HTMLButtonElement;
  /** Approve and stop asking for equal requests in this Codex session (parallel channel only). */
  readonly session: HTMLButtonElement;
  /** Send the answers of a question request. */
  readonly answer: HTMLButtonElement;
  /** Deny (opens the form, or denies directly on the parallel channel). */
  readonly deny: HTMLButtonElement;
  /** Hand the request back to the terminal. */
  readonly terminal: HTMLButtonElement;

  constructor(handlers: ActionHandlers) {
    this.approve = h(
      'button',
      { class: 'ui-btn ui-perm__btn ui-perm__btn--allow', type: 'button', on: { click: () => handlers.send({ behavior: 'allow' }) } },
      tr('✓ Aprovar'),
    );
    this.session = sessionButton(handlers);
    this.answer = h(
      'button',
      { class: 'ui-btn ui-perm__btn ui-perm__btn--allow', type: 'button', hidden: true, on: { click: () => handlers.answer() } },
      tr('✓ Responder'),
    );
    this.deny = h(
      'button',
      {
        class: 'ui-btn ui-perm__btn ui-perm__btn--deny',
        type: 'button',
        attrs: { 'aria-expanded': 'false' },
        on: { click: () => handlers.deny() },
      },
      tr('✕ Recusar…'),
    );
    this.terminal = terminalButton(handlers);
    this.el = h('div', { class: 'ui-perm__actions' }, this.approve, this.session, this.answer, this.deny, this.terminal);
  }

  /** Shows the buttons the request allows, with their texts and disabled state. */
  render(view: ActionView): void {
    const { ask, busy, channel } = view;
    // Parallel channel: the buttons the channel offers, without "Answer in the terminal" (the terminal already shows it).
    setHidden(this.approve, ask || (!!channel && !channel.approve));
    setHidden(this.session, !channel?.session);
    setHidden(this.answer, !ask);
    setHidden(this.deny, !!channel && !channel.deny);
    setHidden(this.terminal, !!channel);
    for (const button of [this.approve, this.session, this.deny, this.terminal]) button.disabled = busy;
    setText(this.deny, channel ? tr('✕ Recusar') : tr('✕ Recusar…'));
    setTitle(this.approve, channel ? tr('Aprovar só este pedido') : '');
    setTitle(this.deny, view.denyTitle);
    setTitle(this.terminal, view.terminalTitle);
  }
}
