// The search box of the session history: typing filters the list, arrows and Enter jump into it, Esc clears it.
import { h } from '../dom.component';
import { tr } from '../../../../shared/i18n.module';

/** What the search box needs from the popover that owns it. */
export interface HistorySearchHandlers {
  /** The text changed (typed or cleared). */
  onQuery(value: string): void;
  /** The session buttons of the list, in order. */
  items(): HTMLButtonElement[];
}

/** The search input of the history popover. */
export function createHistorySearchInput(handlers: HistorySearchHandlers): HTMLInputElement {
  const input = h('input', {
    class: 'ui-search__input',
    type: 'search',
    attrs: {
      placeholder: tr('Buscar por título, projeto ou conta'),
      'aria-label': tr('Buscar sessões por título, projeto ou conta'),
      autocomplete: 'off',
      spellcheck: 'false',
    },
  });
  input.addEventListener('input', () => handlers.onQuery(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      handlers.items()[0]?.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      handlers.items()[0]?.click();
    } else if (event.key === 'Escape' && input.value) {
      // The first Esc clears the search; the next one closes the popover (the browser's light dismiss).
      event.preventDefault();
      event.stopPropagation();
      input.value = '';
      handlers.onQuery('');
    }
  });
  return input;
}
