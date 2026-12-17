// Top bar: brand, connection, counters, per-account usage and control buttons.
import type { OfficeSnapshot } from '../../../../shared/types.type';
import { access } from '../../net/access.module';
import type { SpawnPanel } from '../spawn/spawn.component';
import type { UiComponent, UiContext } from '../context.type';
import { h, iconButton, setAttr, setHidden, setText, setTitle, setVariant } from '../dom.component';
import { formatInt } from '../format.module';
import { ICONS } from '../icons/icons.module';
import { computeCounters, shellWaitingAgents, waitingAgents, type Counters } from '../model.module';
import { focusPermission, nextPermissionAgent, permissionAgents } from '../permission/permission.component';
import {
  createBrandMark,
  createConnectionPill,
  createCounter,
  createDemoBadge,
  createShellsCounter,
  createTopbarButtons,
  type CounterRefs,
} from './builders.component';
import { COUNTERS } from './counters.data';
import { connectionLabel, connectionTitle, shellsCounterTexts, waitingCounterTitle } from './text.util';
import { UsageCards } from '../usage/usage.component';
import { VersionChip } from '../version.component';
import { wordmark } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

/** The top bar of the UI. */
export class TopBar implements UiComponent {
  readonly el: HTMLElement;
  private pill: HTMLElement;
  private pillText: HTMLElement;
  private demoBadge: HTMLElement;
  /** Line under the brand (connection, version, tags): the Crew World chip goes in here (ui/create-ui.module.ts). */
  private status: HTMLElement;
  private counters = new Map<keyof Counters, CounterRefs>();
  private shellsBtn: HTMLButtonElement;
  /** Next agent of the shells button (successive clicks go through all of them, starting with whoever has waited longest). */
  private shellCursor = 0;
  private usage: UsageCards;
  private version: VersionChip;
  private hadOpen = false;
  private sidebarBtn: HTMLButtonElement;
  private feedBtn: HTMLButtonElement;
  private timelapseBtn: HTMLButtonElement;
  readonly settingsBtn: HTMLButtonElement;
  /** Opens the Crew World window (next to Settings); the window decides when it shows up. */
  private readonly spawnBtn: HTMLButtonElement;
  private readonly spawnPanel: SpawnPanel;
  /** Group of the panel buttons (feed, Crew World, settings, help); the history goes in here (ui/create-ui.module.ts). */
  readonly panelGroup: HTMLElement;

  constructor(private ctx: UiContext) {
    const mark = createBrandMark();
    const { pill, text } = createConnectionPill();
    this.pill = pill;
    this.pillText = text;
    this.demoBadge = createDemoBadge();

    const counterWrap = this.createCounterWrap();
    this.shellsBtn = this.counters.get('shells')!.el as HTMLButtonElement;

    this.usage = new UsageCards(ctx);

    const buttons = createTopbarButtons(ctx);
    this.sidebarBtn = buttons.sidebarBtn;
    this.feedBtn = buttons.feedBtn;
    this.timelapseBtn = buttons.timelapseBtn;
    this.settingsBtn = buttons.settingsBtn;
    this.spawnBtn = buttons.spawnBtn;
    this.spawnPanel = buttons.spawnPanel;
    this.version = new VersionChip(ctx);
    this.status = h('div', { class: 'ui-topbar__status' }, this.pill, this.version.el, this.demoBadge);
    this.panelGroup = this.createPanelGroup();

    this.el = h(
      'header',
      { class: 'ui-topbar', role: 'banner' },
      h(
        'div',
        { class: 'ui-topbar__left' },
        this.sidebarBtn,
        h('div', { class: 'ui-brand' }, mark, h('div', { class: 'ui-brand__text' }, wordmark(), this.status)),
      ),
      counterWrap,
      this.usage.el,
      h('div', { class: 'ui-topbar__right' }, this.createViewGroup(), this.panelGroup),
    );
  }

  private createCounterWrap(): HTMLElement {
    const wrap = h('div', { class: 'ui-counters', role: 'group', attrs: { 'aria-label': tr('Resumo do escritório') } });
    for (const definition of COUNTERS) {
      const refs = createCounter(definition, () => this.focusFirstWaiting());
      this.counters.set(definition.key, refs);
      wrap.append(refs.el);
    }
    const shells = createShellsCounter(() => this.focusNextShell());
    this.counters.set('shells', shells);
    wrap.insertBefore(shells.el, this.counters.get('waiting')!.el);
    return wrap;
  }

  private createViewGroup(): HTMLElement {
    const { ctx } = this;
    return h(
      'div',
      { class: 'ui-btn-group', role: 'group', attrs: { 'aria-label': tr('Câmera') } },
      iconButton(ICONS.overview, tr('Visão geral (O)'), () => ctx.camera('overview')),
      iconButton(ICONS.zoomOut, tr('Afastar (−)'), () => ctx.camera('zoomOut')),
      iconButton(ICONS.zoomIn, tr('Aproximar (+)'), () => ctx.camera('zoomIn')),
    );
  }

  private createPanelGroup(): HTMLElement {
    return h(
      'div',
      { class: 'ui-btn-group', role: 'group', attrs: { 'aria-label': tr('Painéis') } },
      this.spawnBtn,
      this.timelapseBtn,
      this.feedBtn,
      this.settingsBtn,
      iconButton(ICONS.help, tr('Ajuda (?)'), () => this.ctx.openHelp()),
    );
  }

  /** Adds a tag to the brand's status line, after the version (e.g. the Crew World chip). */
  addStatus(badge: HTMLElement): void {
    this.status.append(badge);
  }

  /** Adds a button of its own window (e.g. My day) to the start of the panel group. */
  addPanelButton(btn: HTMLElement): void {
    this.panelGroup.prepend(btn);
  }

  render(): void {
    const { store } = this.ctx;
    const snapshot = store.snapshot;
    this.renderConnection(snapshot);
    const now = this.ctx.now();
    const counts = computeCounters(snapshot, now);
    this.renderCounters(counts);
    this.renderWaiting(counts.waiting, snapshot);
    this.renderShells(counts.shells, now);

    this.usage.render();
    this.version.render();
    setHidden(this.spawnBtn, !access().spawn || store.mock || store.replaying);

    this.sidebarBtn.setAttribute('aria-pressed', String(this.ctx.isPanelOpen('sidebar')));
    this.feedBtn.setAttribute('aria-pressed', String(this.ctx.isPanelOpen('feed')));
    this.timelapseBtn.setAttribute('aria-pressed', String(this.ctx.isTimelapseOpen()));
    setHidden(this.timelapseBtn, store.mock);
  }

  private renderConnection(snapshot: OfficeSnapshot | null): void {
    const connection = this.ctx.store.connection;
    if (connection === 'open') this.hadOpen = true;
    setText(this.pillText, connectionLabel(connection, this.hadOpen));
    setVariant(this.pill, 'is-', connection);
    setTitle(this.pill, connectionTitle(connection));
    setHidden(this.demoBadge, !(connection === 'open' && snapshot?.meta.demo));
  }

  private renderCounters(counts: Counters): void {
    for (const definition of COUNTERS) {
      const refs = this.counters.get(definition.key)!;
      const count = counts[definition.key];
      const word = count === 1 ? definition.singular : definition.plural;
      setText(refs.value, formatInt(count));
      setText(refs.label, word);
      setAttr(refs.el, 'aria-label', `${formatInt(count)} ${word}`);
    }
  }

  private renderWaiting(waiting: number, snapshot: OfficeSnapshot | null): void {
    const button = this.counters.get('waiting')!.el as HTMLButtonElement;
    button.classList.toggle('is-active', waiting > 0);
    button.disabled = waiting === 0;
    // Requests that can be answered from here (permission hook: permissions and questions): the tip says how many.
    const answerable = permissionAgents(snapshot?.agents ?? []).length;
    button.classList.toggle('has-answer', answerable > 0);
    setTitle(button, waitingCounterTitle(answerable));
  }

  private renderShells(count: number, now: number): void {
    const refs = this.counters.get('shells')!;
    setHidden(this.shellsBtn, count === 0);
    if (count === 0) {
      this.shellCursor = 0;
      return;
    }
    const all = this.ctx.store.snapshot?.agents ?? [];
    const agents = shellWaitingAgents(all, now);
    setText(refs.value, formatInt(count));
    setText(refs.label, count === 1 ? 'shell' : 'shells');
    const texts = shellsCounterTexts({ count, agents, all, now });
    setAttr(refs.el, 'aria-label', texts.ariaLabel);
    setTitle(refs.el, texts.title);
  }

  private focusNextShell(): void {
    const agents = shellWaitingAgents(this.ctx.store.snapshot?.agents ?? [], this.ctx.now());
    if (!agents.length) return;
    // If the current one is already selected, goes to the next in the queue.
    const selection = this.ctx.selection();
    let index = this.shellCursor % agents.length;
    if (selection?.type === 'agent' && agents[index].id === selection.id) index = (index + 1) % agents.length;
    this.shellCursor = index + 1;
    this.ctx.select({ type: 'agent', id: agents[index].id }, { focus: true });
  }

  private focusFirstWaiting(): void {
    // Whoever has a request to answer from the office comes first (successive clicks go through all of them).
    const agents = this.ctx.store.snapshot?.agents ?? [];
    const selection = this.ctx.selection();
    const next = nextPermissionAgent(agents, selection?.type === 'agent' ? selection.id : undefined);
    if (next) return focusPermission(this.ctx, next.id);
    const first = waitingAgents(agents)[0];
    if (first) this.ctx.select({ type: 'agent', id: first.id }, { focus: true });
  }
}
