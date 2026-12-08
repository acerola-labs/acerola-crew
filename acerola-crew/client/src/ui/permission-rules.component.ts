// "Approve and do not ask again" row of the permission card: one button per rule suggested by Claude Code.
import type { PermissionSuggestionInfo } from '../../../shared/types.type';
import { h, KeyedList, setHidden, setText, setTitle } from './dom.component';
import { destinationLabel } from './permission-model.module';
import { tr } from '../../../shared/i18n.module';

/** The suggested "always allow" rules. */
export class RuleSuggestions {
  /** The labelled row, hidden until there are rules to show. */
  readonly el: HTMLElement;
  private readonly list: KeyedList<PermissionSuggestionInfo, HTMLButtonElement>;

  constructor(onPick: (suggestionIndex: number) => void) {
    const rules = h('div', { class: 'ui-perm__rules' });
    this.list = new KeyedList<PermissionSuggestionInfo, HTMLButtonElement>(rules, {
      animate: false,
      key: (suggestion) => String(suggestion.index),
      create: (suggestion) => h('button', { class: 'ui-btn ui-perm__rule', type: 'button', on: { click: () => onPick(suggestion.index) } }),
      update: (button, suggestion) => {
        const rule = suggestion.rules.join(', ');
        setText(button, `${rule} · ${destinationLabel(suggestion.destination)}`);
        setTitle(button, tr('Aprovar agora e não perguntar de novo: {0} ({1})', [rule, destinationLabel(suggestion.destination)]));
      },
    });
    this.el = h(
      'div',
      { class: 'ui-perm__always', hidden: true },
      h('span', { class: 'ui-perm__always-label', text: tr('Aprovar e não perguntar de novo:') }),
      rules,
    );
  }

  /** Shows the rules (or none), with the buttons disabled while the card cannot answer. */
  render(suggestions: readonly PermissionSuggestionInfo[], state: { hidden: boolean; busy: boolean }): void {
    this.list.sync([...suggestions]);
    for (const button of this.list.container.querySelectorAll('button')) button.disabled = state.busy;
    setHidden(this.el, state.hidden);
  }
}
