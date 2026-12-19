// Status row of the agent view: status dot, label and "since", plus the Follow, Center and Dismiss buttons.
import type { UiContext } from '../context.type';
import { canDismiss } from '../dismiss.util';
import type { AgentViewData } from './drawer.type';
import { h, setAttr, setHidden, setText, setTitle } from '../dom.component';
import { formatClock, relativeTime } from '../format.module';
import { ICONS } from '../icons/icons.module';
import { statusLabel, type ShellWait } from '../model.module';
import { createStatusDot, updateStatusDot } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

/** What the buttons of the row trigger. */
export interface StatusActions {
  /** Toggles the camera follow. */
  follow(): void;
  /** Dismisses the selected agent from the office. */
  dismiss(): void;
}

/** A button with an icon and a text label. */
function iconTextButton(props: { icon: string; text: string; title: string; onClick: () => void; extraClass?: string }): HTMLButtonElement {
  const button = h('button', {
    class: `ui-btn${props.extraClass ?? ''}`,
    type: 'button',
    title: props.title,
    on: { click: props.onClick },
  });
  button.innerHTML = props.icon;
  button.append(h('span', { text: props.text }));
  return button;
}

/** The status row. */
export class AgentStatusRow {
  /** The row element. */
  readonly el: HTMLElement;
  private readonly dot = createStatusDot();
  private readonly statusText = h('span', { class: 'ui-status__text' });
  private readonly statusSince = h('span', { class: 'ui-status__since' });
  private readonly followButton: HTMLButtonElement;
  /** "Dismiss": removes the character from the office on this page (the session stays open). */
  private readonly dismissButton: HTMLButtonElement;

  constructor(
    private readonly ctx: UiContext,
    actions: StatusActions,
  ) {
    this.followButton = h('button', {
      class: 'ui-btn',
      type: 'button',
      attrs: { 'aria-pressed': 'false' },
      title: tr('Câmera acompanha o agente (F)'),
      on: { click: () => actions.follow() },
    });
    this.followButton.innerHTML = ICONS.follow;
    this.followButton.append(h('span', { text: tr('Seguir') }));
    const centerButton = iconTextButton({
      icon: ICONS.center,
      text: tr('Centralizar'),
      title: tr('Levar a câmera até o agente'),
      onClick: () => ctx.focusSelection(),
    });
    this.dismissButton = iconTextButton({
      icon: ICONS.close,
      text: tr('Dispensar'),
      title: tr('Tira o personagem do escritório desta página. A sessão continua aberta, e ele volta sozinho se ela fizer algo novo.'),
      onClick: actions.dismiss,
      extraClass: ' ui-btn--dismiss',
    });
    this.el = h(
      'div',
      { class: 'ui-status' },
      h('span', { class: 'ui-status__label' }, this.dot, this.statusText, this.statusSince),
      h('span', { class: 'ui-status__actions' }, this.followButton, centerButton, this.dismissButton),
    );
  }

  /** Redraws the status; `wait` is the shell wait the agent is in, if any. */
  render(data: AgentViewData, wait: ShellWait | null): void {
    const { agent, live, now } = data;
    // Stopped on a long command shows as "Waiting for the shell", as in the office.
    const status = wait ? 'shell' : agent.status;
    updateStatusDot(this.dot, status);
    setText(this.statusText, statusLabel(status));
    // Stopped on a long command: the "since" is the command's start (the server status stays 'working').
    const since = wait?.foreground ? wait.since : agent.statusSince;
    setText(this.statusSince, relativeTime(since, now));
    setTitle(this.statusSince, tr('Desde {0}', [formatClock(since)]));
    const following = this.ctx.world.getOptions().followSelected;
    setAttr(this.followButton, 'aria-pressed', String(following));
    this.followButton.classList.toggle('is-on', following);
    // Dismiss: only a main agent that is in the office (a subagent leaves with its main one).
    setHidden(this.dismissButton, !live || !canDismiss(agent, this.ctx.dismissed));
  }
}
