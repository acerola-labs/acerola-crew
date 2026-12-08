// Plain-language explanation block of the permission card: risk badge, what, why and context.
import { tr } from '../../../shared/i18n.module';
import { h, setHidden, setText, setTitle } from './dom.component';
import type { PlainView } from './permission-model.module';

/** The highlighted explanation under the card title. */
export class PlainExplanation {
  /** The block, hidden until there is an explanation. */
  readonly el: HTMLElement;
  private readonly risk = h('span', { class: 'ui-perm__risk' });
  private readonly what = h('p', { class: 'ui-perm__plain-what' });
  private readonly why = h('p', { class: 'ui-perm__plain-why' });
  private readonly context = h('p', { class: 'ui-perm__plain-ctx', hidden: true });

  constructor() {
    this.el = h('div', { class: 'ui-perm__plain', hidden: true }, this.risk, this.what, this.why, this.context);
  }

  /** Shows the explanation. */
  render(plain: PlainView): void {
    if (this.risk.dataset.risk !== plain.risk) {
      this.risk.dataset.risk = plain.risk;
      this.risk.className = `ui-perm__risk ${plain.riskClass}`;
    }
    setText(this.risk, plain.riskText);
    setTitle(this.risk, plain.why);
    setText(this.what, plain.what);
    setText(this.why, plain.why);
    setHidden(this.why, !plain.why);
    setText(this.context, plain.context);
    setHidden(this.context, !plain.context);
    this.what.classList.toggle('is-refined', plain.refined);
    setTitle(
      this.what,
      plain.refined
        ? tr('Explicação refinada pelo Claude Code deste computador (CREW_EXPLICAR=claude)')
        : tr('Explicação automática do Crew, sem modelo de IA'),
    );
  }
}
