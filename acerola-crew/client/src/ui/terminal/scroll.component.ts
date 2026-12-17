// Scrolling of the conversation: follows the newest messages while the user is at the end, and offers a jump button
// ("↓ Novas mensagens") when they are reading above.
import { h, setHidden, setText } from '../dom.component';
import { STICK_PX } from './terminal.config';
import { tr } from '../../../../shared/i18n.module';

/** Where the user was reading: the first visible row and how far its top was from the top of the scroll area. */
export interface ScrollAnchor {
  key: string;
  offset: number;
}

/** The scrollable conversation area and the button that brings the user back to its end. */
export class TerminalScroll {
  /** The scrollable element. */
  readonly el: HTMLElement;
  /** Jump-to-end button (it lives beside the scroll area, not inside it). */
  readonly newButton: HTMLElement;
  /** Stuck to the end: new messages scroll the view. */
  follow = true;
  /** Items that arrived while the user was reading above. */
  unread = 0;

  /** `visibleRows` = rows shown with the current filter (the jump button hides when there is nothing to jump over). */
  constructor(
    content: HTMLElement[],
    private visibleRows: () => number,
  ) {
    this.el = h('div', { class: 'ui-term__scroll', tabIndex: 0, attrs: { 'aria-label': tr('Conversa da sessão') } }, ...content);
    this.el.addEventListener('scroll', () => this.onScroll(), { passive: true });
    this.newButton = h('button', { class: 'ui-term__new', type: 'button', hidden: true, on: { click: () => this.jumpToEnd() } });
    // Window resized: whoever is at the end keeps seeing the end.
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.follow && this.scrollToEnd()).observe(this.el);
  }

  /** Back to the initial state of a new conversation: following, with nothing unread. */
  reset(): void {
    this.follow = true;
    this.unread = 0;
  }

  scrollToEnd(): void {
    this.el.scrollTop = this.el.scrollHeight;
  }

  /** Updates the jump button from the follow state, the unread count and the visible rows. */
  renderNewButton(): void {
    setHidden(this.newButton, this.follow || this.visibleRows() === 0);
    setText(this.newButton, this.unread > 0 ? tr('↓ Novas mensagens') : tr('↓ Ir para o fim'));
  }

  /** Follows the end again only if the view is near it (after the search scrolled somewhere). */
  syncFollow(): void {
    this.follow = this.distanceToEnd() <= STICK_PX;
    this.renderNewButton();
  }

  /** Runs `remove` (which takes rows out of the top) keeping the text the user reads in the same place. */
  keepPositionDuring(remove: () => void): void {
    const before = this.follow ? 0 : this.el.scrollHeight;
    remove();
    // Reading above: compensates the height that left the top so the text does not jump.
    if (!this.follow) this.el.scrollTop -= before - this.el.scrollHeight;
  }

  /** The first row that ends below the top of the view (skipping rows hidden by the filter). */
  captureAnchor(rows: ReadonlyMap<string, HTMLElement>): ScrollAnchor | null {
    const top = this.el.scrollTop;
    for (const [key, row] of rows) {
      if (row.classList.contains('is-filtered')) continue;
      if (row.offsetTop + row.offsetHeight > top) return { key, offset: row.offsetTop - top };
    }
    return null;
  }

  /** Puts the row of `anchor` back at the same distance from the top. */
  restoreAnchor(anchor: ScrollAnchor, row: HTMLElement): void {
    this.el.scrollTop = row.offsetTop - anchor.offset;
  }

  focus(): void {
    this.el.focus({ preventScroll: true });
  }

  private distanceToEnd(): number {
    return this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight;
  }

  private onScroll(): void {
    const atEnd = this.distanceToEnd() <= STICK_PX;
    if (atEnd === this.follow) return;
    this.follow = atEnd;
    if (atEnd) this.unread = 0;
    this.renderNewButton();
  }

  private jumpToEnd(): void {
    this.follow = true;
    this.unread = 0;
    this.scrollToEnd();
    this.renderNewButton();
  }
}
