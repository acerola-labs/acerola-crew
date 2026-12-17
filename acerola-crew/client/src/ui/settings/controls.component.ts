// Controls shared by the settings groups: an on/off switch row and a segmented (radio group) row.
import { h, setAttr } from '../dom.component';

/** The parts of a switch row the panel keeps to update it later. */
export interface SwitchRefs {
  btn: HTMLButtonElement;
  hint: HTMLElement;
}

/** A segmented control: its row and the way to mark the chosen value. */
export interface Segmented<T extends string> {
  row: HTMLElement;
  set(value: T): void;
}

/** A settings row with a label, a hint and an on/off switch. */
export function switchRow(label: string, hintText: string, onToggle: () => void): SwitchRefs & { row: HTMLElement } {
  const labelId = `ui-sw-${label.replace(/\W+/g, '-').toLowerCase()}`;
  const btn = h(
    'button',
    { class: 'ui-switch', type: 'button', role: 'switch', attrs: { 'aria-checked': 'false', 'aria-labelledby': labelId } },
    h('span', { class: 'ui-switch__knob' }),
  );
  btn.addEventListener('click', onToggle);
  const hint = h('span', { class: 'ui-set__hint', text: hintText });
  const row = h(
    'div',
    { class: 'ui-set' },
    h('div', { class: 'ui-set__text' }, h('span', { class: 'ui-set__label', text: label, attrs: { id: labelId } }), hint),
    btn,
  );
  return { row, btn, hint };
}

/** Index of the option an arrow key moves to, wrapping around at both ends. */
function neighborIndex(index: number, count: number, key: 'ArrowRight' | 'ArrowLeft'): number {
  return (index + (key === 'ArrowRight' ? 1 : count - 1)) % count;
}

/** A settings row with a label and a radio group of text options; arrows move between the options. */
export function segmented<T extends string>(label: string, options: readonly [T, string][], onPick: (value: T) => void): Segmented<T> {
  const group = h('div', { class: 'ui-seg', role: 'radiogroup', attrs: { 'aria-label': label } });
  const buttons = options.map(([value, text], index) => {
    const button = h('button', { class: 'ui-seg__opt', type: 'button', role: 'radio', text, attrs: { 'aria-checked': 'false' } });
    button.addEventListener('click', () => onPick(value));
    button.addEventListener('keydown', (event) => {
      // Arrows move between the options (radiogroup pattern).
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      event.stopPropagation();
      const nextIndex = neighborIndex(index, options.length, event.key);
      onPick(options[nextIndex][0]);
      buttons[nextIndex].focus();
    });
    group.append(button);
    return button;
  });
  const row = h('div', { class: 'ui-set ui-set--stack' }, h('span', { class: 'ui-set__label', text: label }), group);
  return {
    row,
    set(chosen: T) {
      options.forEach(([value], index) => {
        const isChosen = value === chosen;
        setAttr(buttons[index], 'aria-checked', String(isChosen));
        buttons[index].tabIndex = isChosen ? 0 : -1;
      });
    },
  };
}
