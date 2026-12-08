// Head of the permission card: icon, title, summary line and the countdown.
import { h, setHidden, setText, setTitle } from './dom.component';
import { ICONS } from './icons.module';
import { cardTitle, timerTitle, whatLine } from './permission-labels.util';
import { expiryText } from './permission-model.module';
import type { CardView } from './permission-view.module';

/** The top row of the card. */
export class CardHead {
  /** The row element. */
  readonly el: HTMLElement;
  private readonly icon = h('span', { class: 'ui-perm__icon', attrs: { 'aria-hidden': 'true' } });
  private readonly title = h('strong', { class: 'ui-perm__title' });
  private readonly what = h('p', { class: 'ui-perm__what' });
  private readonly timer = h('span', { class: 'ui-perm__timer' });

  constructor() {
    this.el = h('div', { class: 'ui-perm__head' }, this.icon, h('div', { class: 'ui-perm__head-text' }, this.title, this.what), this.timer);
  }

  /** Swaps the icon for a question (help) or a permission (lock) request. */
  setKind(ask: boolean): void {
    this.icon.innerHTML = ask ? ICONS.help : ICONS.lock;
  }

  /** Redraws the title, the summary and the countdown. */
  render(view: CardView): void {
    setText(this.title, cardTitle(view));
    setText(this.what, whatLine(view));
    // The plain explanation takes the highlight, so the summary line is hidden (it moves into the details).
    setHidden(this.what, !!view.plain);
    // Parallel channel: no deadline (the request waits here and in the terminal at once).
    setHidden(this.timer, view.parallel);
    if (view.parallel) return;
    setText(this.timer, expiryText(view.request.expiresAt, view.now, view.options.seconds));
    setTitle(this.timer, timerTitle(view));
  }
}
