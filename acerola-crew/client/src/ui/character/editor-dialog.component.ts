// The dialog markup of the character editor: head, preview and name on the side, the parts and the saved styles, the footer.
import { tr } from '../../../../shared/i18n.module';
import type { AppearanceFields } from '../appearance-fields.component';
import type { CharacterStyles } from './styles.component';
import { h, iconButton } from '../dom.component';
import { ICONS } from '../icons/icons.module';

/** Pieces the dialog lays out, plus what it does on keys, Escape and a click on the backdrop. */
export interface EditorDialogParts {
  fields: AppearanceFields;
  styles: CharacterStyles;
  nameInput: HTMLInputElement;
  error: HTMLElement;
  saveBtn: HTMLButtonElement;
  resetBtn: HTMLButtonElement;
  /** The "Sortear" button. */
  rollBtn: HTMLButtonElement;
  /** The "Cancelar" button. */
  cancelBtn: HTMLButtonElement;
  /** Closes the editor and discards the draft. */
  onCancel(): void;
  onKey(event: KeyboardEvent): void;
}

/** The text field for the agent's name. */
export function createNameInput(maxLength: number): HTMLInputElement {
  return h('input', { class: 'ui-char__name', type: 'text', attrs: { maxlength: maxLength, autocomplete: 'off', spellcheck: 'false' } });
}

/** A text button of the editor; `className` is the full class list. */
export function createEditorButton(className: string, text: string, onClick: () => void, title?: string): HTMLButtonElement {
  return h('button', { class: className, type: 'button', text, title, on: { click: onClick } });
}

/** Left column: the preview, the name field, "Sortear" and the note that the character is per project. */
function createSide(parts: EditorDialogParts): HTMLElement {
  return h(
    'div',
    { class: 'ui-char__side' },
    parts.fields.preview,
    h('label', { class: 'ui-char__label' }, h('span', { text: tr('Nome') }), parts.nameInput),
    parts.rollBtn,
    h('p', { class: 'ui-muted ui-small', text: tr('Vale para o projeto: a próxima sessão nesta sala chega com este personagem.') }),
  );
}

/** Bottom bar: the error line and the save, cancel and reset buttons. */
function createFooter(parts: EditorDialogParts): HTMLElement {
  return h(
    'div',
    { class: 'ui-char__footer' },
    parts.error,
    h('div', { class: 'ui-char__actions' }, parts.saveBtn, parts.cancelBtn, parts.resetBtn),
  );
}

/** The modal dialog, closed until the editor starts. */
export function createEditorDialog(parts: EditorDialogParts): HTMLDialogElement {
  const close = iconButton(ICONS.close, tr('Fechar'), parts.onCancel, 'ui-icon-btn--sm');
  const dialog: HTMLDialogElement = h(
    'dialog',
    {
      class: 'ui-dialog ui-char-dialog',
      attrs: { 'aria-labelledby': 'ui-char-title' },
      on: {
        keydown: parts.onKey,
        cancel: (event) => {
          event.preventDefault();
          parts.onCancel();
        },
        click: (event) => {
          if (event.target === dialog) parts.onCancel();
        },
      },
    },
    h('div', { class: 'ui-dialog__head' }, h('h2', { text: tr('Editar personagem'), attrs: { id: 'ui-char-title' } }), close),
    h(
      'div',
      { class: 'ui-char' },
      createSide(parts),
      h('div', { class: 'ui-char__main' }, parts.styles.el, h('hr', { class: 'ui-char__divider' }), parts.fields.groups),
      parts.styles.wardrobe,
    ),
    createFooter(parts),
  );
  return dialog;
}
