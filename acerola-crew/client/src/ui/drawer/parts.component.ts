// Small building blocks of the details drawer: titled sections and the copy button.
import { copyText, h, iconButton, setTitle } from '../dom.component';
import { ICONS } from '../icons/icons.module';
import { tr } from '../../../../shared/i18n.module';

const COPIED_FEEDBACK_MS = 1_400;

/** A titled section: the element, its title and the small text on the right of the heading. */
export interface Section {
  el: HTMLElement;
  title: HTMLElement;
  extra: HTMLElement;
}

/** A titled section with the given children. */
export function section(title: string, ...children: (Node | null)[]): Section {
  const titleEl = h('h3', { class: 'ui-sec__title', text: title });
  const extra = h('span', { class: 'ui-sec__extra' });
  const element = h(
    'section',
    { class: 'ui-sec' },
    h('div', { class: 'ui-sec__head' }, titleEl, extra),
    ...children.filter((child): child is Node => !!child),
  );
  return { el: element, title: titleEl, extra };
}

/** Icon button that copies the text and briefly shows whether it worked. */
export function copyButton(getText: () => string, label: string): HTMLButtonElement {
  const button = iconButton(
    ICONS.copy,
    label,
    async () => {
      const copied = await copyText(getText());
      button.classList.toggle('is-done', copied);
      button.innerHTML = copied ? ICONS.check : ICONS.copy;
      setTitle(button, copied ? tr('Copiado!') : tr('Não foi possível copiar'));
      setTimeout(() => {
        button.classList.remove('is-done');
        button.innerHTML = ICONS.copy;
        setTitle(button, label);
      }, COPIED_FEEDBACK_MS);
    },
    'ui-icon-btn--sm',
  );
  return button;
}
