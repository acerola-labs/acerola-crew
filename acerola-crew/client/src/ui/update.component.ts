// New-version notice: when the server starts serving another build of the client (for example after `npm run docker:up`),
// this page is out of date: it does not know the new states and features. Shows the notice and reloads by itself in a few
// seconds (it can be postponed).
import type { OfficeStore } from '../net/store/store.component';
import { h, setHidden, setText } from './dom.component';
import { tr } from '../../../shared/i18n.module';

/** Seconds of countdown before the page reloads by itself. */
const RELOAD_IN_S = 5;
/** Interval of the countdown. */
const TICK_MS = 1_000;

/** Banner that announces an updated server and reloads the page after a short countdown. */
export class UpdateBanner {
  readonly el: HTMLElement;
  private text: HTMLElement;
  private timer: ReturnType<typeof setInterval> | null = null;
  private secondsLeft = RELOAD_IN_S;

  constructor(
    store: OfficeStore,
    private reload: () => void = () => location.reload(),
  ) {
    this.text = h('span');
    const reloadNow = h('button', {
      class: 'ui-btn ui-btn--sm',
      type: 'button',
      text: tr('Recarregar agora'),
      on: { click: () => this.reload() },
    });
    const later = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr('Depois'), on: { click: () => this.postpone() } });
    this.el = h(
      'div',
      { class: 'ui-banner ui-banner--update', role: 'status', hidden: true },
      h('span', { class: 'ui-banner__dot', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-banner__text' }, this.text),
      reloadNow,
      later,
    );
    store.on('update', () => this.start());
  }

  private start(): void {
    setHidden(this.el, false);
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private tick(): void {
    if (this.secondsLeft <= 0) {
      this.stop();
      this.reload();
      return;
    }
    setText(this.text, tr('O Crew foi atualizado. Recarregando em {0} s…', [this.secondsLeft]));
    this.secondsLeft--;
  }

  private postpone(): void {
    this.stop();
    setText(this.text, tr('O Crew foi atualizado. Recarregue a página quando quiser.'));
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
