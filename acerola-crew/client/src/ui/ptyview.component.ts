// The window of the interactive terminal as DOM: title bar, tabs, the xterm body and the "open in another terminal" notice.
import type { AccountInfo } from '../../../shared/types.type';
import { h, iconButton, setHidden, setText } from './dom.component';
import { ICONS } from './icons/icons.module';
import type { TermActions } from './termactions.component';
import type { TermTabs } from './termtabs.component';
import { createAccountChip, updateAccountChip } from './widgets.component';
import { tr } from '../../../shared/i18n.module';

/** The components the window hosts but other modules own. */
export interface PtyViewParts {
  actions: TermActions;
  tabs: TermTabs;
  /** Maximize/restore button. */
  maximize: HTMLElement;
  onClose: () => void;
}

/** Who the bar shows. */
export interface WhoView {
  name: string;
  /** Account of the agent; null leaves the chip as it is. */
  account: { info: AccountInfo | undefined; id: string } | null;
  /** Project or conversation name. */
  roomText: string;
  /** Short state beside the name ("encerrado", "reconectando…"). */
  stateText: string;
}

/** The DOM of the interactive terminal window. */
export class PtyView {
  /** The window element. */
  readonly el: HTMLElement;
  /** The title bar (the handle to drag the window). */
  readonly bar: HTMLElement;
  /** The xterm body. */
  readonly screen: HTMLElement;
  /** The close button (receives the focus when the terminal gives it up with F6). */
  readonly closeButton: HTMLElement;
  private away: HTMLElement;
  private awayTitle: HTMLElement;
  private name: HTMLElement;
  private account: HTMLElement;
  private room: HTMLElement;
  private state: HTMLElement;

  constructor(parts: PtyViewParts) {
    const icon = h('span', { class: 'ui-term__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.terminal;
    this.account = createAccountChip('sm');
    this.name = h('strong', { class: 'ui-term__name' });
    this.room = h('span', { class: 'ui-term__room' });
    this.state = h('span', { class: 'ui-pty__state', role: 'status' });
    this.closeButton = iconButton(
      ICONS.close,
      tr('Fechar a janela (a sessão continua rodando)'),
      parts.onClose,
      'ui-icon-btn--sm ui-term__close',
    );
    this.bar = h(
      'div',
      { class: 'ui-term__bar' },
      icon,
      h('span', { class: 'ui-term__kind', text: tr('terminal') }),
      h('div', { class: 'ui-term__who' }, this.account, this.name, this.room),
      this.state,
      h('span', { class: 'ui-pty__live', text: tr('interativo') }),
      parts.actions.el,
      parts.maximize,
      this.closeButton,
    );
    this.screen = h('div', { class: 'ui-pty__body' });
    this.awayTitle = h('p', { class: 'ui-pty__away-title' });
    this.away = this.createAwayNotice();
    this.el = h(
      'section',
      { class: 'ui-term ui-pty', role: 'dialog', hidden: true, attrs: { 'aria-label': tr('Terminal') } },
      this.bar,
      parts.tabs.el,
      this.screen,
      this.away,
    );
  }

  /** Fills the bar with who is shown, and (when given) the title of the "other terminal" notice. */
  renderWho(who: WhoView, awayTitle?: string): void {
    setText(this.name, who.name);
    if (who.account) updateAccountChip(this.account, who.account.info, who.account.id);
    setText(this.room, who.roomText);
    setText(this.state, who.stateText);
    if (awayTitle === undefined) return;
    setText(this.awayTitle, awayTitle);
    setHidden(this.awayTitle, !awayTitle);
  }

  /** Switches between the xterm screen and the "open in another terminal" notice. */
  setMode(away: boolean): void {
    setHidden(this.away, !away);
    setHidden(this.screen, away);
    this.el.classList.toggle('is-away', away);
  }

  private createAwayNotice(): HTMLElement {
    return h(
      'div',
      { class: 'ui-pty__away', hidden: true },
      h('strong', { text: tr('Esta sessão está aberta em outro terminal') }),
      this.awayTitle,
      h('p', {
        class: 'ui-muted',
        text: tr('Use "Assumir daqui" (no topo) para encerrar lá e continuar a mesma conversa nesta janela, podendo digitar.'),
      }),
    );
  }
}
