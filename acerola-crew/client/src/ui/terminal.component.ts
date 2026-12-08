// Terminal: a floating window over the office with the conversation of a session (prompts, answers, tools and results)
// in the format Claude Code shows it, live through the SSE stream GET /api/agents/:id/terminal (`init` replaces
// everything; `append` adds), or the transcript of a history session (GET /api/sessions/:account/:sessionId/terminal).
// The footer has the status line, the agent's task list, the end-of-turn question and the message box; search, filter and
// the copy buttons come from ui/termtools.component.ts. The DOM uses only textContent (answers go through ui/markdown.component.ts).
// This file is the window itself; its pieces live in ui/terminal-*.ts and everything they export is re-exported here.
import type { AgentInfo, RecentSession } from '../../../shared/types.type';
import type { UiComponent, UiContext } from './context.type';
import { favorites } from './favorites.component';
import { createFavStar, favoriteSessionOf, updateFavStar } from './favstar.component';
import { h } from './dom.component';
import { maximizeButton, Movable } from './movable.component';
import type { PtyControl } from './pty.component';
import { TermActions } from './termactions.component';
import { TermTabs } from './termtabs.component';
import { TerminalBody } from './terminal-body.component';
import { createCopier } from './terminal-copy.component';
import { TerminalConversation } from './terminal-conversation.component';
import { TerminalFeed } from './terminal-feed.component';
import type { TerminalControl } from './terminal-entry.type';
import { TerminalFoot } from './terminal-foot.component';
import { TerminalFilterBar } from './terminal-filter.component';
import { TerminalHead } from './terminal-head.component';
import { sessionTerminalUrl, terminalUrl } from './terminal-parse.util';
import { TerminalSearch } from './terminal-search.component';
import { sessionKey } from './terminal-session.util';
import { terminalShortcut, type TerminalShortcut } from './terminal-shortcut.util';
import { TerminalStream } from './terminal-stream.module';
import type { TerminalFilter } from './termtools.component';
import { tr } from '../../../shared/i18n.module';

export * from './terminal-api.module';

/** The element that has the focus, if it is an HTML element. */
function activeElement(): HTMLElement | null {
  return typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

/** The terminal window: the conversation of an agent (live) or of a history session. */
export class TerminalPanel implements UiComponent, TerminalControl {
  readonly el: HTMLElement;
  /** Told when the panel appears (the interactive terminal window closes: the two take turns in the same place). */
  onShow: (() => void) | null = null;
  private id: string | null = null;
  /** History session open in the panel (null = an agent's terminal). */
  private session: RecentSession | null = null;
  private last: AgentInfo | null = null;
  private opener: HTMLElement | null = null;
  private stream = new TerminalStream();
  private conversation: TerminalConversation;
  private feed: TerminalFeed;
  private body: TerminalBody;
  private head: TerminalHead;
  private filterBar: TerminalFilterBar;
  private search: TerminalSearch;
  private foot: TerminalFoot;
  /** Star: favorites the open session (the history's or the agent's), the same list as the History panel. */
  private favStar = createFavStar('ui-icon-btn--sm');
  /** "Assumir daqui" and "Encerrar" (interactive terminal on). */
  private actions: TermActions | null;
  /** Tabs of the project's agents. */
  private tabs: TermTabs;
  private movable: Movable;
  private shortcuts: Record<TerminalShortcut, (event: KeyboardEvent) => void> = {
    find: () => this.search.open(),
    step: (event) => this.search.go(event.shiftKey ? -1 : 1),
    escape: () => this.escape(),
  };

  constructor(
    private ctx: UiContext,
    pty?: PtyControl,
  ) {
    this.actions = pty ? new TermActions(ctx, pty, true) : null;
    this.tabs = new TermTabs(ctx);
    this.conversation = new TerminalConversation(createCopier((text) => ctx.announce(text)));
    this.body = new TerminalBody(
      this.conversation.list,
      () => this.conversation.visibleRows,
      () => this.connect(),
    );
    this.search = new TerminalSearch({
      rows: this.conversation.rows,
      scroll: this.body.scroll,
      hasConversation: () => this.id !== null,
      focusLog: () => this.focusLog(),
    });
    this.filterBar = new TerminalFilterBar((filter) => this.setFilter(filter));
    this.feed = new TerminalFeed({
      conversation: this.conversation,
      scroll: this.body.scroll,
      search: this.search,
      stream: this.stream,
      filter: () => this.filterBar.value,
      now: () => ctx.now(),
      onChange: () => this.renderState(),
    });
    favorites.subscribe(() => this.render());
    this.head = this.createHead();
    this.foot = new TerminalFoot(ctx, { onEscape: () => this.focusLog(), refreshStatus: () => this.renderFooter() });
    this.el = this.createWindow();
    this.el.addEventListener('keydown', (event) => this.onKey(event));
    // Dragging the bar loosens the window (ui/movable.component.ts).
    this.movable = new Movable(this.el, this.head.el, { key: 'crew.move.term', enabled: () => !ctx.isNarrow() });
  }

  get agentId(): string | null {
    return this.session ? null : this.id;
  }

  get isOpen(): boolean {
    return this.id !== null;
  }

  open(agentId: string, opener: HTMLElement | null = activeElement()): void {
    this.start(agentId, null, opener);
  }

  openSession(session: RecentSession, opener: HTMLElement | null = activeElement()): void {
    // Still open and in the office: the agent's live terminal (with the status in the footer).
    if (session.open && session.agentId && this.ctx.agent(session.agentId)) return this.open(session.agentId, opener);
    this.start(sessionKey(session.account, session.sessionId), session, opener);
  }

  close(): void {
    if (this.id === null) return;
    this.stream.disconnect();
    this.foot.status.stop();
    this.search.close(false);
    const hadFocus = this.el.contains(document.activeElement) || document.activeElement === document.body;
    this.id = null;
    this.session = null;
    this.last = null;
    this.el.hidden = true;
    this.feed.clear();
    const opener = this.opener;
    this.opener = null;
    if (hadFocus && opener?.isConnected) opener.focus({ preventScroll: true });
    this.ctx.invalidate();
  }

  toggle(agentId: string, opener: HTMLElement | null = activeElement()): void {
    if (this.agentId === agentId) this.close();
    else this.open(agentId, opener);
  }

  /** Esc: the first one closes the search; the next one, the terminal. Returns false if nothing was open. */
  escape(): boolean {
    if (this.id === null) return false;
    if (this.search.isOpen) this.search.close(this.el.contains(document.activeElement));
    else this.close();
    return true;
  }

  render(): void {
    if (this.id === null) return;
    if (this.session) this.head.renderSession(this.session, this.el);
    else this.renderAgentHead();
    const live = this.session ? null : (this.ctx.agent(this.id) ?? null);
    this.actions?.render(live);
    this.tabs.render(live ? live.id : null);
    this.renderFooter();
    this.foot.tasks.render(live);
    this.renderState();
    // Messages only for the live session (in the history the box says the session ended).
    this.foot.composer.render(this.session ? undefined : this.ctx.agent(this.id), this.id);
    updateFavStar(this.favStar, this.session ?? (this.last ? favoriteSessionOf(this.ctx, this.last) : null));
    // After the box: the buttons only count when it is ready to send.
    this.foot.reply.render(live ?? undefined);
  }

  private createHead(): TerminalHead {
    const maximize = maximizeButton(
      () => this.movable,
      () => this.focusPrompt(),
    );
    const buttons = { find: this.search.findButton, favorite: this.favStar, actions: this.actions?.el ?? null, maximize };
    const head = new TerminalHead(this.ctx, buttons, () => this.close());
    // A double click on the bar also maximizes/restores (movable.component.ts): the focus returns to the message box.
    head.el.addEventListener('dblclick', () => this.focusPrompt());
    return head;
  }

  private createWindow(): HTMLElement {
    const tools = h('div', { class: 'ui-term__tools' }, this.filterBar.el, this.search.el);
    const attrs = { 'aria-label': tr('Terminal') };
    return h(
      'section',
      { class: 'ui-term', role: 'dialog', hidden: true, tabIndex: -1, attrs },
      this.head.el,
      this.tabs.el,
      tools,
      this.body.el,
      this.foot.el,
    );
  }

  /** Opens the panel on a new conversation (agent or history session); the same conversation just gets the focus. */
  private start(id: string, session: RecentSession | null, opener: HTMLElement | null): void {
    if (opener && !this.el.contains(opener)) this.opener = opener;
    if (this.id === id) {
      this.focusPrompt();
      return;
    }
    // One terminal at a time: opening another replaces the current one (the search and the filter keep applying).
    this.stream.disconnect();
    this.feed.clear();
    this.id = id;
    this.session = session;
    this.last = session ? null : (this.ctx.agent(id) ?? null);
    this.feed.startFresh();
    if (this.el.hidden) this.movable.restore();
    this.el.hidden = false;
    this.onShow?.();
    this.el.classList.toggle('is-session', !!session);
    this.connect();
    this.render();
    this.focusPrompt();
    this.ctx.invalidate();
  }

  private renderAgentHead(): void {
    const live = this.ctx.agent(this.id!);
    if (live) this.last = live;
    this.head.renderAgent(this.last, this.el, !!live);
  }

  private onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    const shortcut = terminalShortcut(event, this.search.isOpen);
    if (!shortcut) return;
    event.preventDefault();
    if (shortcut !== 'step') event.stopPropagation();
    this.shortcuts[shortcut](event);
  }

  // ---------------------------------------------------------------- stream

  private connect(): void {
    this.stream.disconnect();
    const id = this.id;
    if (id === null) return;
    const url = this.session ? sessionTerminalUrl(this.session.account, this.session.sessionId) : terminalUrl(id);
    this.stream.connect(url, {
      onState: () => this.renderState(),
      onInit: (init) => this.feed.onInit(init),
      onAppend: (entries) => this.feed.ingest(entries, false),
    });
  }

  private setFilter(filter: TerminalFilter): void {
    if (filter === this.filterBar.value) return;
    this.filterBar.value = filter;
    this.filterBar.render();
    this.conversation.applyFilter(filter);
    // The current result may have vanished with the filter.
    this.search.filterChanged();
    if (this.body.scroll.follow) this.body.scroll.scrollToEnd();
    this.renderState();
  }

  // ---------------------------------------------------------------- focus, state and footer

  private focusLog(): void {
    this.body.scroll.focus();
  }

  /** On open: the message box, if it can be typed in; otherwise the conversation (ended session, no extension). */
  private focusPrompt(): void {
    const textarea = this.foot.composer.el.querySelector('textarea');
    if (textarea && !textarea.disabled && textarea.offsetParent) textarea.focus({ preventScroll: true });
    else this.focusLog();
  }

  private renderState(): void {
    this.head.showReconnecting(this.stream.state === 'reconnecting');
    this.body.render({
      connection: this.stream.state,
      isSession: this.session !== null,
      loaded: this.feed.loaded,
      truncated: this.feed.truncated,
      rows: this.conversation.size,
      visibleRows: this.conversation.visibleRows,
    });
  }

  private renderFooter(): void {
    if (this.id === null) return;
    const now = this.ctx.now();
    if (this.session) {
      // History session: time of the last activity (the transcript may have grown since the listing).
      this.foot.status.renderSession({ session: this.session, lastEntryAt: this.feed.lastEntryAt, now });
      return;
    }
    const agent = this.ctx.agent(this.id);
    this.foot.status.renderAgent({ agent, last: this.last, agents: this.ctx.store.snapshot?.agents ?? [], now });
  }
}
