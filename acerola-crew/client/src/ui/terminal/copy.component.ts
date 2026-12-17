// The discreet copy button of each terminal entry (shows on hover or focus) and its "Copiado" confirmation.
import { copyText, h, setText, setTitle } from '../dom.component';
import { ICONS } from '../icons/icons.module';
import { COPIED_MS } from './terminal.config';
import type { Copier } from './rows.component';
import { tr } from '../../../../shared/i18n.module';

/** The parts of a copy button that change with the outcome of the copy. */
interface CopyButtonParts {
  button: HTMLElement;
  icon: HTMLElement;
  done: HTMLElement;
}

function showCopyOutcome(parts: CopyButtonParts, copied: boolean): void {
  const { button, icon, done } = parts;
  button.classList.toggle('is-done', copied);
  button.classList.toggle('is-fail', !copied);
  icon.innerHTML = copied ? ICONS.check : ICONS.copy;
  setText(done, copied ? tr('Copiado') : tr('Não foi possível copiar'));
  setTitle(button, copied ? tr('Copiado') : tr('Não foi possível copiar'));
}

function resetCopyButton(parts: CopyButtonParts, label: string): void {
  const { button, icon, done } = parts;
  button.classList.remove('is-done', 'is-fail');
  icon.innerHTML = ICONS.copy;
  setText(done, tr('Copiado'));
  setTitle(button, label);
}

/** Builds the copy buttons; `announce` tells screen readers whether the copy worked. */
export function createCopier(announce: (text: string) => void): Copier {
  return (text, what) => {
    const label = tr('Copiar {0}', [what]);
    const icon = h('span', { class: 'ui-term__copy-icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.copy;
    const done = h('span', { class: 'ui-term__copy-done', text: tr('Copiado') });
    const button = h('button', { class: 'ui-term__copy', type: 'button', title: label, attrs: { 'aria-label': label } }, icon, done);
    const parts: CopyButtonParts = { button, icon, done };
    let timer: ReturnType<typeof setTimeout> | null = null;
    button.addEventListener('click', async (event) => {
      event.stopPropagation();
      const copied = await copyText(text);
      showCopyOutcome(parts, copied);
      announce(copied ? tr('Copiado.') : tr('Não foi possível copiar.'));
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => resetCopyButton(parts, label), COPIED_MS);
    });
    return button;
  };
}
