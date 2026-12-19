// Activity feed (collapsible bottom panel): the latest office events, from the oldest to the newest.
import { partsKey } from '../../../shared/appearance/appearance.module';
import type { AgentInfo, FeedItem } from '../../../shared/types.type';
import { createAvatar, createAvatarPlaceholder, updateAvatar } from './avatar.component';
import type { UiComponent, UiContext } from './context.type';
import { h, KeyedList, setAttr, setHidden, setText, setTitle } from './dom.component';
import { feedItemOfSocialEvent, rowTitle } from './feed-items.util';
import { formatClock } from './format.module';
import { ICONS } from './icons/icons.module';
import { shellDoneKind } from './model.module';
import { officeIsEmpty } from './overlays.component';
import { createAccountChip, updateAccountChip } from './widgets.component';
import { tr } from '../../../shared/i18n.module';

/** How many events the feed keeps (and how many wait while it is paused). */
const VISIBLE = 50;
/** Counter of the "new" pill stops here ("99 novas"). */
const NEW_PILL_MAX = 99;
/** The feed counts as scrolled up when this many pixels of it are below the viewport. */
const SCROLLED_UP_PX = 24;

type AgentMeta = Pick<AgentInfo, 'seed' | 'look' | 'kind' | 'account' | 'parts'>;

/** The activity feed panel: a log of events that pauses while it is hovered or scrolled up. */
export class FeedPanel implements UiComponent {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private rows: KeyedList<FeedItem>;
  private items: FeedItem[] = [];
  private pending: FeedItem[] = [];
  private pendingCounts = new Map<string | undefined, number>();
  private hovering = false;
  private scrolledUp = false;
  private newPill: HTMLButtonElement;
  private ticker: HTMLElement;
  private toggleBtn: HTMLButtonElement;
  private empty: HTMLElement;
  private filterNote: HTMLElement;
  /** Look/account of the agents with stored events (the feed outlives the agent's departure). */
  private meta = new Map<string, AgentMeta>();

  constructor(private ctx: UiContext) {
    this.list = h('ol', { class: 'ui-feed__list', role: 'log', attrs: { 'aria-label': tr('Eventos recentes'), 'aria-live': 'off' } });
    this.rows = new KeyedList<FeedItem>(this.list, {
      key: (item) => item.id,
      create: (item) => this.createRow(item),
      update: (row, item) => this.updateRow(row, item),
    });
    this.empty = h('p', { class: 'ui-feed__empty', text: tr('Os eventos dos agentes aparecem aqui assim que acontecem.') });
    this.newPill = h('button', { class: 'ui-feed__new', type: 'button', hidden: true, on: { click: () => this.resume() } });
    this.ticker = h('span', { class: 'ui-feed__ticker', attrs: { 'aria-hidden': 'true' } });
    this.filterNote = h('span', { class: 'ui-feed__filter', hidden: true });
    this.toggleBtn = h('button', { class: 'ui-icon-btn ui-icon-btn--sm', type: 'button', on: { click: () => ctx.togglePanel('feed') } });
    const scroller = h('div', { class: 'ui-feed__scroll' }, this.list, this.empty);
    this.wireScroller(scroller);
    this.el = h(
      'section',
      { class: 'ui-panel ui-feed', attrs: { 'aria-label': tr('Feed de atividade'), id: 'ui-feed' } },
      h(
        'div',
        { class: 'ui-feed__head' },
        h(
          'button',
          { class: 'ui-feed__title', type: 'button', on: { click: () => ctx.togglePanel('feed') } },
          h('h2', { text: tr('Atividade') }),
          this.filterNote,
          this.ticker,
        ),
        this.newPill,
        this.toggleBtn,
      ),
      scroller,
    );
    this.wireStore();
    this.appendPending(ctx.store.feed.slice(-VISIBLE));
    this.wireSocialEvents();
  }

  /** Pauses the scrolling while the mouse is over the list or the user has scrolled up. */
  private wireScroller(scroller: HTMLElement): void {
    scroller.addEventListener('scroll', () => {
      this.scrolledUp = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > SCROLLED_UP_PX;
      if (!this.scrolledUp && !this.hovering) this.flushSoon();
    });
    scroller.addEventListener('mouseenter', () => (this.hovering = true));
    scroller.addEventListener('mouseleave', () => {
      this.hovering = false;
      this.flushSoon();
    });
  }

  private wireStore(): void {
    this.ctx.store.on('feed', (fresh) => {
      this.appendPending(fresh);
      this.ctx.invalidate();
    });
    // The same item better described (e.g. the Codex "Concluiu" swapped for the one from the rollout): replaced in place, not counted as new.
    this.ctx.store.on('feedUpdate', (updated) => {
      const byId = new Map(updated.map((item) => [item.id, item]));
      this.items = this.items.map((item) => byId.get(item.id) ?? item);
      this.pending = this.pending.map((item) => byId.get(item.id) ?? item);
      this.ctx.invalidate();
    });
  }

  /** Matches and bets settled in the office (social life) enter the feed as local events. */
  private wireSocialEvents(): void {
    this.ctx.world.onSocialEvent?.((event) => {
      const agent = this.ctx.agent(event.agentId);
      if (!agent) return;
      this.appendPending([feedItemOfSocialEvent(event, agent)]);
      this.ctx.invalidate();
    });
  }

  render(): void {
    this.syncMeta();
    const open = this.ctx.isPanelOpen('feed');
    const paused = this.hovering || this.scrolledUp;
    if (this.pending.length && (!paused || !open)) this.flush();
    this.pruneMeta();

    // Sidebar account filter: it applies to the feed too.
    const hidden = this.ctx.prefs.hiddenAccounts;
    const filtering = hidden.length > 0;
    const { visible, pending } = this.filtered(filtering);
    this.renderNewPill({ shown: paused && open, hidden });
    this.renderEmpty(visible.length, filtering);
    this.renderFilterNote(hidden);
    const latest = pending[pending.length - 1] ?? visible[visible.length - 1];
    setText(this.ticker, latest ? `${latest.agentName}: ${latest.activity.icon} ${latest.activity.text}` : '');
    this.renderToggle(open);
    // Accounts may have changed color/name (or the filter changed): updates the visible rows.
    if (open) this.rows.sync(visible);
  }

  /** The stored and the pending items that pass the sidebar account filter. */
  private filtered(filtering: boolean): { visible: FeedItem[]; pending: FeedItem[] } {
    if (!filtering) return { visible: this.items, pending: this.pending };
    return { visible: this.items.filter((item) => this.visible(item)), pending: this.pending.filter((item) => this.visible(item)) };
  }

  /** Remembers the look and account of every agent in the office. */
  private syncMeta(): void {
    for (const agent of this.ctx.store.snapshot?.agents ?? []) {
      const known = this.meta.get(agent.id);
      if (!known || known.seed !== agent.seed || known.account !== agent.account || partsKey(known.parts) !== partsKey(agent.parts)) {
        this.meta.set(agent.id, { seed: agent.seed, look: agent.look, kind: agent.kind, account: agent.account, parts: agent.parts });
      }
    }
  }

  private renderNewPill(options: { shown: boolean; hidden: string[] }): void {
    let newCount = 0;
    for (const [account, count] of this.pendingCounts) if (!account || !options.hidden.includes(account)) newCount += count;
    setHidden(this.newPill, !(options.shown && newCount > 0));
    if (newCount) setText(this.newPill, newCount === 1 ? tr('1 nova') : tr('{0} novas', [Math.min(newCount, NEW_PILL_MAX)]));
  }

  private renderEmpty(visibleCount: number, filtering: boolean): void {
    // Empty office: the center card already explains; the feed only shows what was there before.
    setHidden(this.empty, visibleCount > 0 || officeIsEmpty(this.ctx));
    setText(
      this.empty,
      filtering && this.items.length > 0
        ? tr('Nenhum evento das contas selecionadas.')
        : tr('Os eventos dos agentes aparecem aqui assim que acontecem.'),
    );
  }

  private renderFilterNote(hidden: string[]): void {
    setHidden(this.filterNote, hidden.length === 0);
    if (!hidden.length) return;
    const names = hidden.map((id) => this.ctx.account(id)?.name ?? id);
    setText(this.filterNote, tr('filtrado'));
    setTitle(this.filterNote, tr('Sem {0} (filtro da barra lateral)', [names.join(', ')]));
  }

  private renderToggle(open: boolean): void {
    this.toggleBtn.innerHTML = open ? ICONS.chevronDown : ICONS.chevronUp;
    const label = open ? tr('Recolher feed ( ] )') : tr('Abrir feed ( ] )');
    setAttr(this.toggleBtn, 'aria-label', label);
    setTitle(this.toggleBtn, label);
    setAttr(this.toggleBtn, 'aria-expanded', String(open));
  }

  /** Account of the event: the item's own (new server) or the agent's, if it has already appeared. */
  private accountOf(item: FeedItem): string | undefined {
    return item.account ?? this.meta.get(item.agentId)?.account ?? this.ctx.agent(item.agentId)?.account;
  }

  private visible(item: FeedItem): boolean {
    const account = this.accountOf(item);
    return !account || !this.ctx.prefs.hiddenAccounts.includes(account);
  }

  private appendPending(fresh: FeedItem[]): void {
    // The per-account count survives the discarding of the oldest pending items.
    for (const item of fresh) {
      const account = this.accountOf(item);
      this.pendingCounts.set(account, (this.pendingCounts.get(account) ?? 0) + 1);
    }
    this.pending.push(...fresh.slice(-VISIBLE));
    this.pending = this.pending.slice(-VISIBLE);
    this.pruneMeta();
  }

  /** Forgets whoever left the office and has no stored event. */
  private pruneMeta(): void {
    const needed = new Set([...this.items, ...this.pending].map((item) => item.agentId));
    for (const agent of this.ctx.store.snapshot?.agents ?? []) needed.add(agent.id);
    for (const id of this.meta.keys()) if (!needed.has(id)) this.meta.delete(id);
  }

  private flush(): void {
    const known = new Set(this.items.map((item) => item.id));
    for (const item of this.pending) if (!known.has(item.id)) this.items.push(item);
    this.pending = [];
    this.pendingCounts.clear();
    this.items = this.items.slice(-VISIBLE);
    this.pruneMeta();
    this.rows.sync(this.ctx.prefs.hiddenAccounts.length ? this.items.filter((item) => this.visible(item)) : this.items);
    const scroller = this.list.parentElement!;
    requestAnimationFrame(() => {
      scroller.scrollTop = scroller.scrollHeight;
    });
  }

  private flushSoon(): void {
    this.scrolledUp = false;
    this.ctx.invalidate();
  }

  private resume(): void {
    this.hovering = false;
    this.scrolledUp = false;
    this.flush();
    this.ctx.invalidate();
  }

  private createRow(item: FeedItem): HTMLElement {
    const meta = this.meta.get(item.agentId) ?? this.metaFromStore(item.agentId);
    const avatar = meta ? createAvatar(meta, 'xs') : createAvatarPlaceholder('xs');
    const button = h(
      'button',
      { class: 'ui-feed__row', type: 'button' },
      h('time', { class: 'ui-feed__time' }),
      avatar,
      h('span', { class: 'ui-feed__who' }),
      createAccountChip('sm'),
      h('span', { class: 'ui-feed__room' }),
      h('span', { class: 'ui-feed__icon', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-feed__text' }),
    );
    button.addEventListener('click', () => {
      if (this.ctx.agent(item.agentId)) this.ctx.select({ type: 'agent', id: item.agentId }, { focus: true });
      else if (this.ctx.store.room(item.roomId)) this.ctx.select({ type: 'room', id: item.roomId }, { focus: true });
    });
    return h('li', { class: 'ui-feed__item' }, button);
  }

  private updateRow(row: HTMLElement, item: FeedItem): void {
    const button = row.firstElementChild as HTMLElement;
    const [time, avatar, who, chip, room, icon, text] = button.children as unknown as HTMLElement[];
    const meta = this.meta.get(item.agentId);
    setText(time, formatClock(item.activity.at));
    setAttr(time, 'datetime', new Date(item.activity.at).toISOString());
    if (meta) updateAvatar(avatar, meta, 'xs');
    setText(who, item.agentName);
    const account = this.accountOf(item);
    updateAccountChip(chip, account ? this.ctx.account(account) : undefined, account ?? '');
    setHidden(chip, !account);
    setText(room, item.roomName);
    setText(icon, item.activity.icon);
    setText(text, item.activity.text);
    row.classList.toggle('is-error', !!item.activity.error);
    row.classList.toggle('is-social', item.id.startsWith('social:'));
    // End of a shell (✅ finished / ❌ failed or interrupted): row with its own highlight.
    const done = shellDoneKind(item.activity);
    row.classList.toggle('is-shell-ok', done === 'ok');
    row.classList.toggle('is-shell-fail', done === 'fail');
    row.classList.toggle('is-gone', !this.ctx.agent(item.agentId));
    setTitle(button, rowTitle(item));
  }

  private metaFromStore(id: string): AgentMeta | undefined {
    const agent = this.ctx.agent(id);
    if (!agent) return undefined;
    const meta = { seed: agent.seed, look: agent.look, kind: agent.kind, account: agent.account, parts: agent.parts };
    this.meta.set(id, meta);
    return meta;
  }
}
