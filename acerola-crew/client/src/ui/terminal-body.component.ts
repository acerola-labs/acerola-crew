// The body of the terminal window: the failure alert, the "previous conversation not loaded" note, the scrolling
// conversation and the placeholder shown while there is nothing to read.
import { h, setHidden, setText } from './dom.component';
import { OPEN_ERROR, SESSION_OPEN_ERROR } from './terminal.config';
import { TerminalScroll } from './terminal-scroll.component';
import type { ConnState } from './terminal-stream.module';
import { tr } from '../../../shared/i18n.module';

/** What decides which notices the body shows. */
export interface BodyView {
  connection: ConnState;
  /** A history session is open (its failure message differs). */
  isSession: boolean;
  /** An `init` already arrived for this conversation. */
  loaded: boolean;
  /** The server cut the beginning of the conversation. */
  truncated: boolean;
  /** Rows on screen. */
  rows: number;
  /** Rows shown with the current filter. */
  visibleRows: number;
}

/** Text of the placeholder when there are no rows at all. */
function emptyText(view: BodyView): string {
  if (!view.loaded) return tr('Abrindo o terminal…');
  return view.isSession ? tr('Nenhuma mensagem nesta sessão.') : tr('Nenhuma mensagem nesta sessão ainda.');
}

/** The window body. */
export class TerminalBody {
  /** The body element. */
  readonly el: HTMLElement;
  readonly scroll: TerminalScroll;
  private alert: HTMLElement;
  private alertText: HTMLElement;
  private note: HTMLElement;
  private placeholder: HTMLElement;

  /** `list` = the element with the rows; `onRetry` = "Tentar de novo". */
  constructor(list: HTMLElement, visibleRows: () => number, onRetry: () => void) {
    const retry = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr('Tentar de novo'), on: { click: onRetry } });
    this.alertText = h('span', { class: 'ui-term__alert-text', text: OPEN_ERROR });
    this.alert = h('div', { class: 'ui-term__alert', role: 'alert', hidden: true }, this.alertText, retry);
    this.note = h('p', { class: 'ui-term__note', text: tr('Conversa anterior não carregada'), hidden: true });
    this.placeholder = h('p', { class: 'ui-term__placeholder' });
    this.scroll = new TerminalScroll([this.note, list, this.placeholder], visibleRows);
    this.el = h('div', { class: 'ui-term__body' }, this.alert, this.scroll.el, this.scroll.newButton);
  }

  /** Shows the alert, the note and the placeholder that fit the state, and the jump button. */
  render(view: BodyView): void {
    setHidden(this.alert, view.connection !== 'failed');
    setText(this.alertText, view.isSession ? SESSION_OPEN_ERROR : OPEN_ERROR);
    setHidden(this.note, !(view.loaded && view.truncated));
    const empty = view.rows === 0;
    const filteredOut = !empty && view.visibleRows === 0;
    setHidden(this.placeholder, !(empty || filteredOut) || view.connection === 'failed');
    if (filteredOut) setText(this.placeholder, tr('Nada para mostrar com este filtro.'));
    else if (empty) setText(this.placeholder, emptyText(view));
    this.scroll.renderNewButton();
  }
}
