// Session history (popover opened by the top bar button): the sessions of the last 7 days of every account, grouped by day,
// with a search by title, project, account or tool ("codex"). Clicking opens the conversation in the terminal ("ended session"
// mode); a session still open opens the agent's live terminal. Only exists with the terminal on (local access). The rules
// (search, grouping, labels) are pure: history-model.util.ts.
import { access } from '../net/access.module';
import type { RecentSession } from '../../../shared/types.type';
import type { UiComponent, UiContext } from './context.type';
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom.component';
import { favorites, sessionKey, splitFavorites } from './favorites.component';
import {
  filterSessions,
  groupSessionsByDay,
  historyFootText,
  historyStateText,
  LIST_NAVIGATION_KEYS,
  nextItemIndex,
  type LoadState,
} from './history-model.util';
import { fetchRecentSessions, HISTORY_URL, loadErrorMessage } from './history-fetch.service';
import { createSessionRow, type HistoryRowDeps } from './history-row.component';
import { createHistorySearchInput } from './history-search.component';
import { ICONS } from './icons.module';
import { resumeCommand } from './resume.util';
import { TERMINAL_UNAVAILABLE_HINT, type TerminalControl } from './terminal.component';
import { tr } from '../../../shared/i18n.module';

export { dayLabel, filterSessions, formatSize, groupSessionsByDay, type SessionDay } from './history-model.util';
export { HISTORY_URL };

/** Closed (click outside) so recently that the same click on the button must not reopen it. */
const REOPEN_GUARD_MS = 250;
/** Gap between the button and the popover, in px. */
const BUTTON_GAP_PX = 8;

/** The history popover and its button. */
export class HistoryPopover implements UiComponent {
  readonly el: HTMLElement;
  /** Top bar button (create-ui puts it in the panel group). */
  readonly button: HTMLButtonElement;
  private input: HTMLInputElement;
  private listEl: HTMLElement;
  private stateEl: HTMLElement;
  private stateText: HTMLElement;
  private retryBtn: HTMLButtonElement;
  private footEl: HTMLElement;
  private sessions: RecentSession[] = [];
  private state: LoadState = 'idle';
  private error = '';
  private query = '';
  private request = 0;
  private closedAt = -Infinity;
  /** What is drawn in the list (avoids redoing the DOM every frame). */
  private drawn = '';
  private rowDeps: HistoryRowDeps;

  constructor(
    private ctx: UiContext,
    private terminal: Pick<TerminalControl, 'openSession'>,
  ) {
    // A star marked here, in the drawer or in another tab: redraws the list if it is open.
    favorites.subscribe(() => {
      if (this.isOpen) this.renderList();
    });
    this.button = iconButton(ICONS.clock, tr('Histórico de sessões'), () => this.toggle(), 'ui-hist-btn');
    setAttr(this.button, 'aria-haspopup', 'dialog');
    setAttr(this.button, 'aria-expanded', 'false');

    this.input = createHistorySearchInput({
      onQuery: (value) => {
        this.query = value;
        this.renderList();
      },
      items: () => this.items(),
    });

    this.stateText = h('span');
    this.retryBtn = h('button', {
      class: 'ui-link-btn',
      type: 'button',
      text: tr('Tentar de novo'),
      hidden: true,
      on: { click: () => void this.load() },
    });
    this.stateEl = h('p', { class: 'ui-hist__state', role: 'status' }, this.stateText, this.retryBtn);
    this.listEl = h('div', { class: 'ui-hist__list', attrs: { 'aria-label': tr('Sessões recentes') } });
    this.listEl.addEventListener('keydown', (event) => this.onListKey(event));
    this.footEl = h('p', { class: 'ui-hist__foot' });
    this.rowDeps = this.createRowDeps();
    this.el = this.createPopover();
    this.el.addEventListener('toggle', () => this.onToggle());
  }

  private createPopover(): HTMLElement {
    const searchIcon = h('span', { class: 'ui-search__icon', attrs: { 'aria-hidden': 'true' } });
    searchIcon.innerHTML = ICONS.search;
    const close = iconButton(ICONS.close, tr('Fechar histórico'), () => this.hide(), 'ui-icon-btn--sm');
    return h(
      'div',
      {
        class: 'ui-popover ui-hist',
        role: 'dialog',
        tabIndex: -1,
        attrs: { 'aria-label': tr('Histórico de sessões'), id: 'ui-history', popover: 'auto' },
      },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: tr('Histórico de sessões') }), close),
      h('p', { class: 'ui-hist__hint', text: tr('Últimos 7 dias, de todas as contas. Clique para ler a conversa no terminal.') }),
      h('label', { class: 'ui-search ui-hist__search' }, searchIcon, this.input),
      this.stateEl,
      this.listEl,
      this.footEl,
    );
  }

  private createRowDeps(): HistoryRowDeps {
    return {
      ctx: this.ctx,
      list: this.listEl,
      openSession: (session) => {
        this.hide();
        this.terminal.openSession(session, this.button);
      },
    };
  }

  /** The browser opened or closed the popover (including light dismiss): keeps the button and the root in step. */
  private onToggle(): void {
    setAttr(this.button, 'aria-expanded', String(this.isOpen));
    this.button.classList.toggle('is-on', this.isOpen);
    if (!this.isOpen) this.closedAt = performance.now();
    this.ctx.root.classList.toggle('has-popover', this.isOpen);
  }

  get isOpen(): boolean {
    try {
      return this.el.matches(':popover-open');
    } catch {
      return this.el.classList.contains('is-open');
    }
  }

  /** Feature available (terminal on: local access and a real server). */
  private get available(): boolean {
    return !!this.ctx.store.snapshot?.meta.terminal && access().terminal && !this.ctx.store.mock;
  }

  toggle(): void {
    if (this.isOpen) return this.hide();
    if (!this.available) {
      this.ctx.announce(`${TERMINAL_UNAVAILABLE_HINT}.`);
      return;
    }
    // The click that closed the popover (outside it, on the button itself) does not reopen it.
    if (performance.now() - this.closedAt < REOPEN_GUARD_MS) return;
    const box = this.button.getBoundingClientRect();
    this.el.style.top = `${Math.round(box.bottom + BUTTON_GAP_PX)}px`;
    this.el.style.right = `${Math.max(BUTTON_GAP_PX, Math.round(innerWidth - box.right - 4))}px`;
    if (typeof this.el.showPopover === 'function') this.el.showPopover();
    else this.el.classList.add('is-open');
    setAttr(this.button, 'aria-expanded', 'true');
    this.button.classList.add('is-on');
    this.ctx.root.classList.add('has-popover');
    this.renderList();
    this.input.focus();
    this.input.select();
    void this.load();
  }

  hide(): void {
    if (typeof this.el.hidePopover === 'function' && this.isOpen) this.el.hidePopover();
    this.el.classList.remove('is-open');
    setAttr(this.button, 'aria-expanded', 'false');
    this.button.classList.remove('is-on');
    this.ctx.root.classList.remove('has-popover');
  }

  render(): void {
    const available = this.available;
    // aria-disabled (not disabled): the button stays focusable and the tip that says why shows on hover.
    setAttr(this.button, 'aria-disabled', available ? null : 'true');
    this.button.classList.toggle('is-disabled', !available);
    setTitle(this.button, available ? tr('Histórico de sessões (últimos 7 dias)') : TERMINAL_UNAVAILABLE_HINT);
    setAttr(
      this.button,
      'aria-label',
      available ? tr('Histórico de sessões') : tr('Histórico de sessões: {0}', [TERMINAL_UNAVAILABLE_HINT]),
    );
    if (!this.isOpen) return;
    if (!available) return this.hide();
    this.renderList();
  }

  /** Fetches the list from the server at every opening (the previous one stays on screen meanwhile). */
  private async load(): Promise<void> {
    const request = ++this.request;
    this.error = '';
    this.state = this.sessions.length ? 'ready' : 'loading';
    this.renderList();
    try {
      const sessions = await fetchRecentSessions();
      if (request !== this.request) return;
      this.sessions = sessions;
      this.state = 'ready';
    } catch (error) {
      if (request !== this.request) return;
      this.error = loadErrorMessage(error);
      this.state = 'error';
    }
    this.renderList();
  }

  private renderList(): void {
    const now = this.ctx.now();
    const split = splitFavorites(favorites.all(), this.sessions);
    if (this.state === 'ready' && JSON.stringify(split.updated) !== JSON.stringify(favorites.all())) favorites.replace(split.updated);
    const accountLabel = (id: string) => this.accountLabel(id);
    const shownFavs = filterSessions(split.favorites, this.query, accountLabel);
    const shownRest = filterSessions(split.rest, this.query, accountLabel);
    const total = split.favorites.length + split.rest.length;
    this.renderStatus({ total, shownCount: shownFavs.length + shownRest.length });
    this.drawList({ now, shownFavs, shownRest });
  }

  /** The line above the list (loading, error, empty) and the count below it. */
  private renderStatus(counts: { total: number; shownCount: number }): void {
    const query = this.query.trim();
    const message = historyStateText({ state: this.state, error: this.error, ...counts, query });
    setText(this.stateText, message);
    setHidden(this.stateEl, !message);
    setHidden(this.retryBtn, this.state !== 'error');
    setText(this.footEl, historyFootText({ ...counts, query }));
    setHidden(this.footEl, !counts.total);
  }

  /** Redraws the list only when its content changes (the list is small: ~150 sessions at most). */
  private drawList(input: { now: number; shownFavs: RecentSession[]; shownRest: RecentSession[] }): void {
    const { now, shownFavs, shownRest } = input;
    const days = groupSessionsByDay(shownRest, now);
    const signature = JSON.stringify([
      favorites.all().map(sessionKey),
      days.map((day) => [day.key, day.label]),
      [...shownFavs, ...shownRest].map((session) => [
        session.account,
        session.sessionId,
        session.title,
        session.lastAt,
        session.open,
        session.agentId && !!this.ctx.agent(session.agentId),
        resumeCommand(session, this.ctx.account(session.account)) ?? '',
      ]),
    ]);
    if (signature === this.drawn) return;
    const focusedKey = (document.activeElement as HTMLElement | null)?.dataset?.session;
    this.drawn = signature;
    const fragment = document.createDocumentFragment();
    if (shownFavs.length)
      fragment.append(
        this.createGroup({ classes: 'ui-hist__day ui-hist__favs', label: tr('Favoritas'), sessions: shownFavs, now, favorite: true }),
      );
    for (const day of days)
      fragment.append(this.createGroup({ classes: 'ui-hist__day', label: day.label, sessions: day.sessions, now, favorite: false }));
    this.listEl.replaceChildren(fragment);
    if (focusedKey)
      this.items()
        .find((item) => item.dataset.session === focusedKey)
        ?.focus();
  }

  private createGroup(group: { classes: string; label: string; sessions: RecentSession[]; now: number; favorite: boolean }): HTMLElement {
    const section = h(
      'section',
      { class: group.classes, attrs: { 'aria-label': group.label } },
      h('h3', { class: 'ui-hist__day-label', text: group.label }),
    );
    for (const session of group.sessions)
      section.append(createSessionRow(this.rowDeps, { session, now: group.now, favorite: group.favorite }));
    return section;
  }

  private items(): HTMLButtonElement[] {
    return [...this.listEl.querySelectorAll<HTMLButtonElement>('.ui-hist__item')];
  }

  /** Arrows, Home and End between the sessions; up arrow on the first goes back to the search. */
  private onListKey(event: KeyboardEvent): void {
    if (!LIST_NAVIGATION_KEYS.includes(event.key)) return;
    const items = this.items();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    if (event.key === 'ArrowUp' && current === 0) return this.input.focus();
    items[nextItemIndex(event.key, current, items.length)]?.focus();
  }

  private accountLabel(id: string): string {
    const account = this.ctx.account(id);
    return account ? `${account.name} ${account.short}` : id;
  }
}
