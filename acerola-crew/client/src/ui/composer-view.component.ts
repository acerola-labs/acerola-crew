// View of the message composer (ui/composer.component.ts): the DOM skeleton (hint, attachments, menu, box row, dictation
// line, status line, tip) and the updates that depend only on the mode of the box and on the send state.
import type { AgentInfo, Provider } from '../../../shared/types.type';
import { ATTACH_TIP, composerTip, type ComposerMode, type SendState } from './composer-model.module';
import { h, setAttr, setHidden, setText, setTitle } from './dom.component';
import { tr } from '../../../shared/i18n.module';

/** The pieces the view puts together. */
export interface ViewParts {
  variant: 'drawer' | 'terminal';
  box: HTMLTextAreaElement;
  /** The `/` and `@` menu list. */
  menuEl: HTMLElement;
  /** The list of pending attachments. */
  attachmentsEl: HTMLElement;
  /** The dictation line and the microphone button. */
  dictationLine: HTMLElement;
  micButton: HTMLElement;
  /** The send button was pressed. */
  onSend(): void;
}

/** The DOM of the message box and what is drawn from the mode and the send state. */
export class ComposerView {
  readonly el: HTMLElement;
  private readonly row: HTMLElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly hint: HTMLElement;
  private readonly tip: HTMLElement | null;
  private readonly status: HTMLElement;
  private readonly terminal: boolean;

  constructor(private readonly parts: ViewParts) {
    const terminal = (this.terminal = parts.variant === 'terminal');
    this.sendButton = h(
      'button',
      {
        class: terminal ? 'ui-msg__send' : 'ui-btn ui-msg__send',
        type: 'button',
        title: tr('Mandar (Enter)'),
        attrs: { 'aria-label': tr('Mandar a mensagem') },
        on: { click: () => parts.onSend() },
      },
      terminal ? '↵' : tr('Enviar'),
    );
    this.row = this.buildRow();
    this.hint = h('p', { class: 'ui-msg__hint', hidden: true });
    this.status = h('p', { class: 'ui-msg__status', role: 'status', hidden: true, attrs: { 'aria-live': 'polite' } });
    this.tip = terminal ? null : h('p', { class: 'ui-msg__tip', text: composerTip() });
    // The menu opens upwards, anchored to the box row.
    const anchor = h('div', { class: 'ui-msg__anchor' }, parts.menuEl, this.row);
    this.el = h(
      'div',
      { class: `ui-msg ui-msg--${parts.variant}` },
      this.hint,
      parts.attachmentsEl,
      anchor,
      parts.dictationLine,
      this.status,
      this.tip,
    );
  }

  private buildRow(): HTMLElement {
    const { box, micButton } = this.parts;
    const row = h('div', { class: `ui-msg__row${this.terminal ? ' ui-term__prompt ui-term__prompt--mic' : ''}` });
    if (this.terminal) row.append(h('span', { class: 'ui-term__caret', text: '>', attrs: { 'aria-hidden': 'true' } }));
    row.append(box, micButton, this.sendButton);
    // A click on the "prompt row" (outside the button) puts the caret in the box, as in a terminal.
    row.addEventListener('mousedown', (event) => {
      if (event.target === row && !box.disabled) {
        event.preventDefault();
        box.focus();
      }
    });
    return row;
  }

  /** The box: enabled state, placeholder and labels (or the reason it is off), the row and the send button. */
  renderBox(agent: AgentInfo | undefined, mode: ComposerMode): void {
    const { box } = this.parts;
    const ready = mode.kind === 'ready';
    box.disabled = !ready;
    const name = agent?.name ?? tr('o agente');
    const placeholder = ready
      ? this.terminal
        ? tr('Mensagem para {0} (Enter manda, Shift+Enter quebra a linha)', [name])
        : tr('Mensagem para {0}…', [name])
      : mode.text;
    setAttr(box, 'placeholder', placeholder);
    setAttr(box, 'aria-label', ready ? tr('Mensagem para {0}', [name]) : mode.text);
    setTitle(box, ready ? '' : mode.text);
    this.row.classList.toggle('is-disabled', !ready);
    setHidden(this.sendButton, !ready);
  }

  /** The hint line and the tip under the box. */
  renderHints(mode: ComposerMode, provider: Provider): void {
    // In the drawer, the plugin hint takes the place of the box; in the terminal it is already in place of the text.
    setHidden(this.row, !this.terminal && mode.kind !== 'ready');
    if (this.tip) {
      setHidden(this.tip, mode.kind !== 'ready');
      setText(this.tip, `${composerTip(provider)} ${ATTACH_TIP}`);
    }
    setHidden(this.hint, this.terminal || mode.kind !== 'hint');
    setText(this.hint, mode.kind === 'hint' ? mode.text : '');
  }

  /** The status line: the text of the last send and its tone. */
  renderStatus(text: string, state: SendState | undefined): void {
    setText(this.status, text);
    setHidden(this.status, !text);
    this.status.classList.toggle('is-error', state?.phase === 'failed' || state?.phase === 'rejected');
    this.status.classList.toggle('is-ok', state?.phase === 'delivered');
  }

  /** Enables or disables the send button. */
  setSendDisabled(disabled: boolean): void {
    this.sendButton.disabled = disabled;
  }
}
