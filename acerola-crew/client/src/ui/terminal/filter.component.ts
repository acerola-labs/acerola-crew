// The segmented filter of the terminal (all / prompts only / no tools): a radio group with arrow-key navigation.
import { h, setAttr } from '../dom.component';
import { TERMINAL_FILTERS, type TerminalFilter } from '../termtools.component';
import { tr } from '../../../../shared/i18n.module';

/** The radio group that chooses which part of the conversation shows. */
export class TerminalFilterBar {
  /** The radio group element. */
  readonly el: HTMLElement;
  /** The option selected now. */
  value: TerminalFilter = 'all';
  private buttons: HTMLButtonElement[] = [];

  constructor(private onSelect: (filter: TerminalFilter) => void) {
    this.el = h('div', { class: 'ui-seg ui-term__filter', role: 'radiogroup', attrs: { 'aria-label': tr('Filtrar a conversa') } });
    for (const [value, text, hint] of TERMINAL_FILTERS) {
      const button = h('button', {
        class: 'ui-seg__opt',
        type: 'button',
        role: 'radio',
        text,
        title: hint,
        attrs: { 'aria-checked': 'false' },
      });
      button.addEventListener('click', () => this.onSelect(value));
      button.addEventListener('keydown', (event) => this.onKey(event, value));
      this.buttons.push(button);
      this.el.append(button);
    }
    this.render();
  }

  /** Marks the selected option (and makes it the only tab stop of the group). */
  render(): void {
    TERMINAL_FILTERS.forEach(([value], index) => {
      const selected = value === this.value;
      setAttr(this.buttons[index], 'aria-checked', String(selected));
      this.buttons[index].tabIndex = selected ? 0 : -1;
    });
  }

  /** Arrows move between the options (radiogroup pattern). */
  private onKey(event: KeyboardEvent, value: TerminalFilter): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    event.stopPropagation();
    const index = TERMINAL_FILTERS.findIndex(([option]) => option === value);
    const count = TERMINAL_FILTERS.length;
    const next = (index + (event.key === 'ArrowRight' ? 1 : count - 1)) % count;
    this.onSelect(TERMINAL_FILTERS[next][0]);
    this.buttons[next].focus();
  }
}
