// Sidebar: search, filter by account and the list of rooms -> agents -> sub-agents.
// A dismissed agent (ui/dismiss.ts) leaves the list and the room counts; at the end of the list there is how many they are and the
// button that brings them all back.
import type { AccountInfo } from '../../../../shared/types.type';
import type { UiComponent, UiContext } from '../context.type';
import { orderRooms } from '../roomorder.util';
import { h, iconButton, KeyedList, setAttr, setHidden, setText, setTitle } from '../dom.component';
import { plural } from '../format.module';
import { ICONS } from '../icons/icons.module';
import { groupRooms, type RoomGroup } from '../model.module';
import { officeIsEmpty } from '../overlays.component';
import { SidebarReorder } from './part-drag.module';
import { AgentNodes } from './node.component';
import { RoomItems } from './room.component';
import { createAccountChip, updateAccountChip } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

/** What the list says when no room shows: the search found nothing, the filter hides everyone or nobody is connected. */
function emptyMessage(input: { filtering: boolean; total: number; query: string }): string {
  const { filtering, total, query } = input;
  if (!filtering || total <= 0) return tr('Nenhuma sessão aberta no momento.');
  return query ? tr('Nenhum agente encontrado para “{0}”.', [query]) : tr('Nenhum agente nas contas selecionadas.');
}

/** The left panel: search box, account filter chips and the list of rooms. */
export class Sidebar implements UiComponent {
  readonly el: HTMLElement;
  private input: HTMLInputElement;
  private query = '';
  private filters: HTMLElement;
  private filterList: KeyedList<AccountInfo, HTMLButtonElement>;
  private scroller: HTMLElement;
  private rooms: KeyedList<RoomGroup>;
  private reorder: SidebarReorder;
  private empty: HTMLElement;
  private emptyText: HTMLElement;
  private clearBtn: HTMLButtonElement;
  /** Line of the dismissed agents at the end of the list. */
  private dismissedLine: HTMLElement;
  private dismissedText: HTMLElement;
  private lastSelKey = '';

  constructor(private ctx: UiContext) {
    this.reorder = new SidebarReorder(ctx, () => this.el);
    const roomItems = new RoomItems(ctx, this.reorder, new AgentNodes(ctx, this.reorder));
    this.input = this.createSearchInput();
    this.filters = h('div', { class: 'ui-acc-filters', role: 'group', attrs: { 'aria-label': tr('Filtrar por conta') } });
    this.filterList = this.createFilterList();

    this.scroller = h('div', { class: 'ui-side__scroll' });
    const list = h('div', { class: 'ui-rooms', role: 'list', attrs: { 'aria-label': tr('Salas') } });
    this.scroller.append(list);
    this.rooms = new KeyedList<RoomGroup>(list, {
      key: (group) => group.room.id,
      create: (group) => roomItems.create(group),
      update: (section, group) => roomItems.update(section, group),
    });

    this.emptyText = h('p');
    this.clearBtn = this.createClearButton();
    this.empty = h('div', { class: 'ui-side__empty', hidden: true }, this.emptyText, this.clearBtn);
    this.scroller.append(this.empty);

    const dismissed = this.createDismissedLine();
    this.dismissedText = dismissed.text;
    this.dismissedLine = dismissed.line;
    this.scroller.append(this.dismissedLine);

    const close = iconButton(ICONS.close, tr('Fechar painel lateral'), () => ctx.togglePanel('sidebar', false), 'ui-side__close');
    this.el = h(
      'aside',
      { class: 'ui-panel ui-sidebar', attrs: { 'aria-label': tr('Salas e agentes'), id: 'ui-sidebar' } },
      h(
        'div',
        { class: 'ui-side__head' },
        h('div', { class: 'ui-side__title' }, h('h2', { text: tr('Escritório') }), close),
        this.createSearchBox(),
        this.filters,
      ),
      this.scroller,
    );
  }

  /** Dismissed: how many, and the button that brings them all back. */
  private createDismissedLine(): { line: HTMLElement; text: HTMLElement } {
    const text = h('span');
    const bringBack = h('button', {
      class: 'ui-link-btn',
      type: 'button',
      text: tr('Trazer de volta'),
      on: { click: () => this.ctx.restoreDismissed() },
    });
    return { line: h('p', { class: 'ui-side__dismissed', hidden: true }, text, bringBack), text };
  }

  private createSearchInput(): HTMLInputElement {
    const input = h('input', {
      class: 'ui-search__input',
      type: 'search',
      attrs: {
        placeholder: tr('Buscar agente, projeto ou conta'),
        'aria-label': tr('Buscar agente, projeto ou conta'),
        autocomplete: 'off',
        spellcheck: 'false',
      },
    });
    input.addEventListener('input', () => {
      this.query = input.value;
      this.ctx.invalidate();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (input.value) {
        input.value = '';
        this.query = '';
        this.ctx.invalidate();
      } else {
        input.blur();
      }
    });
    return input;
  }

  private createSearchBox(): HTMLElement {
    const searchIcon = h('span', { class: 'ui-search__icon', attrs: { 'aria-hidden': 'true' } });
    searchIcon.innerHTML = ICONS.search;
    return h('label', { class: 'ui-search' }, searchIcon, this.input, h('kbd', { class: 'ui-kbd', text: '/', title: tr('Atalho: /') }));
  }

  private createFilterList(): KeyedList<AccountInfo, HTMLButtonElement> {
    return new KeyedList<AccountInfo, HTMLButtonElement>(this.filters, {
      animate: false,
      key: (account) => account.id,
      create: (account) => {
        const button = h(
          'button',
          { class: 'ui-acc-filter', type: 'button' },
          createAccountChip('sm'),
          h('span', { class: 'ui-acc-filter__name' }),
        );
        button.addEventListener('click', () => this.toggleAccount(account.id));
        return button;
      },
      update: (button, account) => {
        const hidden = this.ctx.prefs.hiddenAccounts.includes(account.id);
        updateAccountChip(button.firstElementChild as HTMLElement, account);
        setText(button.lastElementChild!, account.name);
        setAttr(button, 'aria-pressed', String(!hidden));
        setTitle(
          button,
          hidden
            ? tr('Mostrar a {0} na lista, no feed e nos avisos', [account.name])
            : tr('Ocultar a {0} na lista, no feed e nos avisos (o escritório continua mostrando todos)', [account.name]),
        );
        button.classList.toggle('is-off', hidden);
      },
    });
  }

  private createClearButton(): HTMLButtonElement {
    return h('button', {
      class: 'ui-link-btn',
      type: 'button',
      text: tr('Limpar filtros'),
      on: {
        click: () => {
          this.input.value = '';
          this.query = '';
          this.ctx.updatePrefs({ hiddenAccounts: [] });
        },
      },
    });
  }

  focusSearch(): void {
    this.input.focus();
    this.input.select();
  }

  render(): void {
    const snapshot = this.ctx.store.snapshot;
    const accounts = snapshot?.accounts ?? [];
    const hidden = new Set(this.ctx.prefs.hiddenAccounts);
    this.filterList.sync(accounts.length > 1 ? accounts : []);
    setHidden(this.filters, accounts.length <= 1);

    // Order of the rooms chosen by the user (dragging the room header).
    const groups = orderRooms(
      groupRooms(snapshot, { query: this.query, hiddenAccounts: hidden, dismissed: this.ctx.dismissed }),
      (group) => group.room.id,
    );
    this.reorder.setShownRooms(groups.map((group) => group.room.id));
    this.rooms.sync(groups);

    this.renderDismissed();
    this.renderEmpty(groups.length, hidden.size);
    this.revealSelection();
  }

  private renderEmpty(groupCount: number, hiddenAccountCount: number): void {
    const query = this.query.trim();
    const filtering = query.length > 0 || hiddenAccountCount > 0;
    const total = (this.ctx.store.snapshot?.agents.length ?? 0) - this.ctx.dismissed.size;
    // Empty office without a filter: the center card already explains; the list does not repeat the notice.
    const showEmpty = groupCount === 0 && (filtering || !officeIsEmpty(this.ctx));
    setHidden(this.empty, !showEmpty);
    if (!showEmpty) return;
    setText(this.emptyText, emptyMessage({ filtering, total, query }));
    setHidden(this.clearBtn, !(filtering && total > 0));
  }

  /** When the selection changes (e.g. a click on the canvas), brings the item into the visible area. */
  private revealSelection(): void {
    const selection = this.ctx.selection();
    const selectionKey = selection ? `${selection.type}:${selection.id}` : '';
    if (selectionKey === this.lastSelKey) return;
    this.lastSelKey = selectionKey;
    if (!selection) return;
    const target =
      selection.type === 'agent'
        ? this.el.querySelector<HTMLElement>(`.ui-agent[data-id="${CSS.escape(selection.id)}"]`)
        : this.el.querySelector<HTMLElement>(`.ui-room[data-key="${CSS.escape(selection.id)}"] .ui-room__head`);
    target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  /** Line "N dismissed · Bring back" at the end of the list (only main agents count). */
  private renderDismissed(): void {
    const mains = (this.ctx.store.snapshot?.agents ?? []).filter(
      (agent) => agent.kind === 'main' && this.ctx.dismissed.has(agent.id),
    ).length;
    setHidden(this.dismissedLine, mains === 0);
    if (mains) setText(this.dismissedText, plural(mains, tr('agente dispensado'), tr('agentes dispensados')));
  }

  private toggleAccount(id: string): void {
    const hidden = new Set(this.ctx.prefs.hiddenAccounts);
    if (hidden.has(id)) hidden.delete(id);
    else hidden.add(id);
    this.ctx.updatePrefs({ hiddenAccounts: [...hidden] });
  }
}
