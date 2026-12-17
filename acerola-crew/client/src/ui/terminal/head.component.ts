// The title bar of the terminal window: who is shown (agent or history session), the reconnecting notice and the buttons.
import type { AgentInfo, RecentSession } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { h, iconButton, setAttr, setHidden, setText, setTitle, setVariant } from '../dom.component';
import { formatDateTime } from '../format.module';
import { ICONS } from '../icons/icons.module';
import { roleLabel } from '../model.module';
import { providerOf } from '../provider.module';
import { sessionProjectName } from './session.util';
import { createAccountChip, createProviderTag, updateAccountChip, updateProviderTag } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

/** The buttons the bar hosts but other components own. */
export interface HeadButtons {
  /** Magnifier that opens the search. */
  find: HTMLElement;
  /** Star that favorites the open session. */
  favorite: HTMLElement;
  /** "Assumir daqui" and "Encerrar" (only when the interactive terminal exists). */
  actions: HTMLElement | null;
  /** Maximize/restore. */
  maximize: HTMLElement;
}

/** The title bar: kind, who, reconnecting notice and the window buttons. */
export class TerminalHead {
  /** The bar element (also the handle to drag the window). */
  readonly el: HTMLElement;
  private kind: HTMLElement;
  private account: HTMLElement;
  private name: HTMLElement;
  private providerTag: HTMLElement;
  private role: HTMLElement;
  private room: HTMLElement;
  private reconnecting: HTMLElement;

  constructor(
    private ctx: UiContext,
    buttons: HeadButtons,
    onClose: () => void,
  ) {
    const icon = h('span', { class: 'ui-term__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.terminal;
    this.kind = h('span', { class: 'ui-term__kind', text: 'terminal' });
    this.account = createAccountChip('sm');
    this.account.hidden = true;
    this.name = h('strong', { class: 'ui-term__name' });
    this.providerTag = createProviderTag('ui-prov--xs');
    this.role = h('span', { class: 'ui-role' });
    this.room = h('span', { class: 'ui-term__room' });
    this.reconnecting = h('span', { class: 'ui-term__reconn', text: tr('reconectando…'), hidden: true, role: 'status' });
    const close = iconButton(ICONS.close, tr('Fechar terminal (Esc)'), onClose, 'ui-icon-btn--sm ui-term__close');
    this.el = h(
      'div',
      { class: 'ui-term__bar' },
      icon,
      this.kind,
      h('div', { class: 'ui-term__who' }, this.account, this.name, this.providerTag, this.role, this.room),
      this.reconnecting,
      buttons.find,
      buttons.favorite,
      ...(buttons.actions ? [buttons.actions] : []),
      buttons.maximize,
      close,
    );
  }

  /** Shows or hides the "reconectando…" notice. */
  showReconnecting(visible: boolean): void {
    setHidden(this.reconnecting, !visible);
  }

  /** Live agent (or the last one seen): name, role and room. `live` = it is still in the snapshot. */
  renderAgent(agent: AgentInfo | null, panel: HTMLElement, live: boolean): void {
    const name = agent?.name ?? tr('Agente');
    setText(this.kind, 'terminal');
    setHidden(this.account, true);
    setText(this.name, name);
    setTitle(this.name, '');
    updateProviderTag(this.providerTag, providerOf(agent));
    setText(this.role, agent ? roleLabel(agent) : '');
    setHidden(this.role, !agent);
    if (agent) setVariant(this.role, 'ui-role--', agent.kind);
    const room = agent ? this.ctx.store.room(agent.roomId) : undefined;
    setText(this.room, room ? tr('sala {0}', [room.name]) : '');
    setTitle(this.room, room?.path ?? '');
    setHidden(this.room, !room);
    setAttr(panel, 'aria-label', tr('Terminal de {0}', [name]));
    panel.classList.toggle('is-gone', !live);
  }

  /** History session: account, title, project and start date. */
  renderSession(session: RecentSession, panel: HTMLElement): void {
    const title = session.title?.trim() || tr('Sessão sem título');
    setText(this.kind, tr('histórico'));
    updateAccountChip(this.account, this.ctx.account(session.account), session.account, session.provider);
    setHidden(this.account, false);
    setText(this.name, title);
    setTitle(this.name, title);
    updateProviderTag(this.providerTag, providerOf(session));
    setHidden(this.role, true);
    setText(this.room, `${sessionProjectName(session)} · ${formatDateTime(session.firstAt ?? session.lastAt)}`);
    setTitle(this.room, session.project ?? session.projectDir);
    setHidden(this.room, false);
    setAttr(panel, 'aria-label', tr('Terminal da sessão {0}', [title]));
    panel.classList.remove('is-gone');
  }
}
