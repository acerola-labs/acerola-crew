// Quick notices (toasts) at the bottom right of the free area (above the feed, left of the drawer).
import type { Notice, NoticeLevel } from '../../../shared/types.type';
import { createAvatar } from './avatar.component';
import type { UiComponent, UiContext } from './context.type';
import { h, iconButton, prefersReducedMotion, setHidden, setText } from './dom.component';
import { ICONS } from './icons/icons.module';
import { focusPermission } from './permission/permission.component';
import { tr } from '../../../shared/i18n.module';

const MAX_VISIBLE = 4;
/** Equal notices inside this window become one (with a counter). */
const DEDUPE_MS = 20_000;
/** How long each kind of notice stays; alerts stay until the agent stops waiting. */
const LIFETIME: Record<NoticeLevel, number> = { info: 5_000, success: 6_000, warn: 9_000, alert: Infinity };
/** A hovered toast never has less than this left when the mouse leaves. */
const MIN_REMAINING_MS = 1_500;
/** Duration of the slide-out animation. */
const LEAVE_MS = 280;
/** How far a leaving toast slides to the right. */
const LEAVE_SLIDE_PX = 24;

interface Toast {
  key: string;
  notice: Notice;
  el: HTMLElement;
  count: HTMLElement;
  /** "Responder" (alerts of whoever has a permission request that can be answered through the office). */
  answer?: HTMLButtonElement;
  repeats: number;
  timer: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
}

/** Stack of toasts: merges repeats, caps how many show at once and removes alerts when the agent stops waiting. */
export class Toasts implements UiComponent {
  readonly el: HTMLElement;
  private toasts: Toast[] = [];

  constructor(private ctx: UiContext) {
    this.el = h('div', { class: 'ui-toasts', attrs: { 'aria-live': 'polite', 'aria-relevant': 'additions', 'aria-label': tr('Avisos') } });
    ctx.store.on('notice', (notice) => this.push(notice));
  }

  /** Shows a notice (or bumps the counter of the identical one that is still on screen). */
  push(notice: Notice): void {
    if (this.isSilenced(notice)) return;
    const key = `${notice.level}|${notice.agentId ?? ''}|${notice.text}`;
    const duplicate = this.toasts.find((toast) => toast.key === key && notice.at - toast.notice.at < DEDUPE_MS);
    if (duplicate) {
      this.bump(duplicate, notice);
      return;
    }
    // A new alert of the same agent replaces the previous one.
    if (notice.level === 'alert' && notice.agentId) {
      this.toasts
        .filter((toast) => toast.notice.level === 'alert' && toast.notice.agentId === notice.agentId)
        .forEach((toast) => this.dismiss(toast));
    }

    const toast = this.create(notice, key);
    this.toasts.push(toast);
    this.el.prepend(toast.el);
    this.arm(toast, LIFETIME[notice.level]);
    while (this.toasts.length > MAX_VISIBLE)
      this.dismiss(this.toasts.find((candidate) => candidate.notice.level !== 'alert') ?? this.toasts[0]);
  }

  /** Alerts go away when the agent stops waiting (or leaves the office). */
  render(): void {
    for (const toast of [...this.toasts]) {
      if (toast.notice.level !== 'alert' || !toast.notice.agentId) continue;
      const agent = this.ctx.agent(toast.notice.agentId);
      if (!agent || agent.status !== 'waiting') this.dismiss(toast);
      // The request can arrive (through the hook) after the notice: the shortcut shows up when it exists.
      else if (toast.answer) setHidden(toast.answer, !agent.permission);
    }
  }

  /** Accounts hidden in the sidebar filter and dismissed agents raise no notices, except "needs you" (it demands action). */
  private isSilenced(notice: Notice): boolean {
    if (notice.level === 'alert' || !notice.agentId) return false;
    const account = this.ctx.agent(notice.agentId)?.account;
    if (account && this.ctx.prefs.hiddenAccounts.includes(account)) return true;
    // Dismissed: you already said you do not want to hear about that session now.
    return this.ctx.dismissed.has(notice.agentId);
  }

  private bump(toast: Toast, notice: Notice): void {
    toast.repeats++;
    toast.notice = notice;
    setText(toast.count, `×${toast.repeats}`);
    setHidden(toast.count, false);
    toast.el.classList.remove('is-bump');
    void toast.el.offsetWidth;
    toast.el.classList.add('is-bump');
    this.arm(toast, LIFETIME[notice.level]);
  }

  private create(notice: Notice, key: string): Toast {
    const agent = notice.agentId ? this.ctx.agent(notice.agentId) : undefined;
    const count = h('span', { class: 'ui-toast__count', hidden: true });
    const body = h(
      'button',
      { class: 'ui-toast__body', type: 'button', title: notice.agentId || notice.roomId ? tr('Mostrar no escritório') : '' },
      agent ? createAvatar(agent, 'xs') : null,
      h('span', { class: 'ui-toast__text', text: notice.text }),
      count,
    );
    body.addEventListener('click', () => this.showInOffice(notice));
    const element = h('div', { class: `ui-toast ui-toast--${notice.level}`, role: notice.level === 'alert' ? 'alert' : 'status' }, body);
    const toast: Toast = { key, notice, el: element, count, repeats: 1, timer: null, remaining: 0, startedAt: 0 };
    if (notice.level === 'alert' && notice.agentId) {
      toast.answer = this.createAnswerButton(notice.agentId, !agent?.permission);
      element.append(toast.answer);
    }
    element.append(iconButton(ICONS.close, tr('Fechar aviso'), () => this.dismiss(toast), 'ui-icon-btn--sm ui-toast__close'));
    // Pauses the lifetime while the mouse is over the toast.
    element.addEventListener('mouseenter', () => this.pause(toast));
    element.addEventListener('mouseleave', () => this.arm(toast, toast.remaining));
    return toast;
  }

  private createAnswerButton(agentId: string, hidden: boolean): HTMLButtonElement {
    return h('button', {
      class: 'ui-toast__answer',
      type: 'button',
      text: tr('Responder'),
      title: tr('Responder pelo escritório (aprovar, recusar ou responder a pergunta)'),
      hidden,
      on: { click: () => focusPermission(this.ctx, agentId) },
    });
  }

  private showInOffice(notice: Notice): void {
    if (notice.agentId && this.ctx.agent(notice.agentId)) this.ctx.select({ type: 'agent', id: notice.agentId }, { focus: true });
    else if (notice.roomId && this.ctx.store.room(notice.roomId)) this.ctx.select({ type: 'room', id: notice.roomId }, { focus: true });
  }

  private arm(toast: Toast, delayMs: number): void {
    if (toast.timer) clearTimeout(toast.timer);
    toast.timer = null;
    toast.remaining = delayMs;
    if (!Number.isFinite(delayMs)) return;
    toast.startedAt = Date.now();
    toast.timer = setTimeout(() => this.dismiss(toast), delayMs);
  }

  private pause(toast: Toast): void {
    if (!toast.timer) return;
    clearTimeout(toast.timer);
    toast.timer = null;
    toast.remaining = Math.max(MIN_REMAINING_MS, toast.remaining - (Date.now() - toast.startedAt));
  }

  private dismiss(toast: Toast): void {
    const index = this.toasts.indexOf(toast);
    if (index < 0) return;
    this.toasts.splice(index, 1);
    if (toast.timer) clearTimeout(toast.timer);
    toast.el.classList.add('is-leaving');
    const remove = () => toast.el.remove();
    if (typeof toast.el.animate !== 'function' || prefersReducedMotion()) return remove();
    const height = `${toast.el.offsetHeight}px`;
    const animation = toast.el.animate(
      [
        { opacity: 1, transform: 'translateX(0)', height },
        { opacity: 0, transform: `translateX(${LEAVE_SLIDE_PX}px)`, height, offset: 0.6 },
        { opacity: 0, transform: `translateX(${LEAVE_SLIDE_PX}px)`, height: '0px', marginBottom: '0px' },
      ],
      { duration: LEAVE_MS, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' },
    );
    animation.onfinish = remove;
  }
}
