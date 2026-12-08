// Deny form of the permission card: optional (or required, on Codex) reason, "interrupt the agent" and the submit button.
import type { PermissionDecision } from '../../../shared/types.type';
import { h, setAttr, setHidden, setTitle } from './dom.component';
import type { PermissionOptions } from './permission-model.module';
import { tr } from '../../../shared/i18n.module';

const MESSAGE_MAX = 1_000;

/** What the form needs from the card. */
export interface DenyHandlers {
  /** Sends the denial. */
  send(decision: PermissionDecision): void;
  /** Closes the form. */
  cancel(): void;
  /** Whether the card cannot answer right now. */
  isBusy(): boolean;
}

/** The form that denies a request. */
export class DenyForm {
  /** The `<form>` element, hidden until the card opens it. */
  readonly el: HTMLFormElement;
  private readonly reason: HTMLTextAreaElement;
  private readonly interrupt: HTMLInputElement;
  private readonly interruptRow: HTMLElement;
  private readonly submitButton: HTMLButtonElement;
  private options: PermissionOptions = { always: false, interrupt: true, reasonRequired: false, seconds: false, note: '' };

  constructor(private readonly handlers: DenyHandlers) {
    this.reason = h('textarea', {
      class: 'ui-perm__reason',
      attrs: {
        rows: 2,
        maxlength: MESSAGE_MAX,
        placeholder: tr('Motivo (opcional, vai para o agente). Ex.: use pnpm em vez de npm'),
        'aria-label': tr('Motivo da recusa (opcional)'),
      },
    });
    this.interrupt = h('input', { type: 'checkbox', class: 'ui-perm__check' });
    this.interruptRow = h(
      'label',
      { class: 'ui-perm__check-row' },
      this.interrupt,
      h('span', { text: tr('Interromper o agente (ele para e espera você)') }),
    );
    this.submitButton = h('button', { class: 'ui-btn ui-perm__btn ui-perm__btn--deny', type: 'submit' }, tr('Recusar'));
    const cancel = h('button', { class: 'ui-btn ui-perm__btn', type: 'button', on: { click: () => handlers.cancel() } }, tr('Cancelar'));
    this.el = h(
      'form',
      { class: 'ui-perm__deny', hidden: true },
      this.reason,
      this.interruptRow,
      h('div', { class: 'ui-perm__actions' }, this.submitButton, cancel),
    );
    // Codex: deny only with a reason (the button lights up when there is text).
    this.reason.addEventListener('input', () => this.syncSubmit());
    this.el.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submit();
    });
    // Esc inside the form closes only the form (not the drawer).
    this.el.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      handlers.cancel();
    });
  }

  /** Clears the typed reason and the interrupt box (new request). */
  reset(): void {
    this.reason.value = '';
    this.interrupt.checked = false;
  }

  /** Puts the focus on the reason field. */
  focusReason(): void {
    this.reason.focus();
  }

  /** Applies the request's options: placeholder, label, interrupt row, disabled state. */
  configure(options: PermissionOptions, isQuestion: boolean): void {
    this.options = options;
    setHidden(this.interruptRow, !options.interrupt);
    setAttr(this.reason, 'placeholder', this.placeholder(isQuestion));
    setAttr(this.reason, 'aria-label', options.reasonRequired ? tr('Motivo da recusa (obrigatório)') : tr('Motivo da recusa (opcional)'));
    const disabled = this.handlers.isBusy();
    for (const field of this.el.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement | HTMLInputElement>('button, textarea, input'))
      field.disabled = disabled;
    this.syncSubmit();
  }

  /** Codex: "Deny" only lights up with a written reason. */
  private syncSubmit(): void {
    const missing = this.options.reasonRequired && !this.reason.value.trim();
    this.submitButton.disabled = this.handlers.isBusy() || missing;
    setTitle(this.submitButton, missing ? tr('Escreva o motivo: o Codex recusa só com um motivo') : '');
  }

  private placeholder(isQuestion: boolean): string {
    if (this.options.reasonRequired) return tr('Motivo (obrigatório no Codex, vai para o agente). Ex.: use pnpm em vez de npm');
    return tr('Motivo (opcional, vai para o agente). Ex.: {0}', [
      isQuestion ? tr('decida você, com o que for mais seguro') : tr('use pnpm em vez de npm'),
    ]);
  }

  private submit(): void {
    const message = this.reason.value.trim().slice(0, MESSAGE_MAX);
    if (this.options.reasonRequired && !message) return this.reason.focus();
    this.handlers.send({
      behavior: 'deny',
      ...(message ? { message } : {}),
      ...(this.options.interrupt && this.interrupt.checked ? { interrupt: true } : {}),
    });
  }
}
