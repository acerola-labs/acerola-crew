// "Meu dia": window with where the day went: the agents' time by status, with the time waiting for you (the human
// bottleneck) in evidence, by project, by hour and by account, the longest waits, tokens and cost.
// Data from GET /api/stats (with ?mock=1, from the same accumulator of shared/daystats.ts running in the browser over the
// simulator). Charts in plain DOM: thin stacked bars, a tooltip on hover and focus, an equivalent table in each card and a
// legend that turns each status on and off. Open on today, it refreshes every 30 s.
// The model (highlights, scales, labels) is pure and tested in ui/daystats-model.module.test.ts; the sections live in the
// daystats-*.component.ts files next to this one.
import {
  systemTimeZone,
  type DayStatsResponse,
  type StatsDaysResponse,
  type StatsSource,
  type TimedStatus,
} from '../../../shared/daystats.module';
import { tr } from '../../../shared/i18n.module';
import type { UiComponent, UiContext } from './context.type';
import { DayControls } from './daystats-controls.component';
import { createDaySource, type DaySource } from './daystats-source.module';
import type { TableKey } from './daystats-card.component';
import type { DaySectionEnv } from './daystats-env.type';
import { ALL_VISIBLE, shouldRefresh } from './daystats-model.module';
import { daySections } from './daystats-sections.component';
import { DayTip } from './daystats-tip.component';
import { h, setHidden, setText } from './dom.component';
import { formatClock } from './format.module';
import { accountProvider } from './provider.module';

const REFRESH_MS = 30_000;
const NOTE =
  tr('Tempo de agentes é a soma de todos eles: dois agentes trabalhando por 1 hora contam 2 horas. ') +
  tr('“Esperando você” é o tempo de mão levantada no escritório (permissão, pergunta ou escolha). ') +
  tr('O Crew só conta o que acontece enquanto ele está rodando.');

/** The "Meu dia" window. */
export class DayPanel implements UiComponent {
  readonly el: HTMLDialogElement;
  private readonly source: DaySource;
  private readonly timeZone = systemTimeZone();
  private days: StatsDaysResponse | null = null;
  private data: DayStatsResponse | null = null;
  private day: string | null = null;
  /** Source chosen by the user (no choice: the server decides; with the demo on, the demo). */
  private sourcePref: StatsSource | undefined;
  private visible = new Set<TimedStatus>(ALL_VISIBLE);
  private tables = new Set<TableKey>();
  private loading = false;
  private error: string | null = null;
  private loadSeq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private demoSeen: boolean | undefined;
  private opener: HTMLElement | null = null;

  private controls: DayControls;
  private status: HTMLElement;
  private statusText: HTMLElement;
  private retry: HTMLButtonElement;
  private content: HTMLElement;
  private tip: DayTip;

  /** `button` = the "Meu dia" button of the top bar (ui/daystats-launcher.component.ts), which reflects whether the window is open. */
  constructor(
    private ctx: UiContext,
    private button: HTMLElement,
  ) {
    this.source = createDaySource(ctx.store);
    this.controls = new DayControls({
      pickDay: (day) => this.pickDay(day),
      pickSource: (source) => this.pickSource(source),
      close: () => this.close(),
    });
    this.statusText = h('span', {});
    this.retry = h('button', {
      class: 'ui-link-btn',
      type: 'button',
      text: tr('Tentar de novo'),
      hidden: true,
      on: { click: () => void this.load(true) },
    });
    // No aria-live: "updated at..." would change every 30 s; errors are announced separately.
    this.status = h('p', { class: 'ui-day__status' }, this.statusText, this.retry);
    this.content = h('div', { class: 'ui-day__content' });
    this.tip = new DayTip(() => this.el);
    this.el = this.buildWindow();
    this.wireWindow();
  }

  /** The dialog: head (title, pickers, close), body (status, content, note) and the tooltip. */
  private buildWindow(): HTMLDialogElement {
    return h(
      'dialog',
      { class: 'ui-dialog ui-day', attrs: { 'aria-labelledby': 'ui-day-title' } },
      this.controls.el,
      h('div', { class: 'ui-day__body' }, this.status, this.content, h('p', { class: 'ui-day__note', text: NOTE })),
      this.tip.el,
    );
  }

  /** Click on the backdrop closes; the keyboard stays inside the window (the office shortcuts do not fire underneath). */
  private wireWindow(): void {
    this.el.addEventListener('click', (event) => {
      if (event.target === this.el) this.close();
    });
    this.el.addEventListener('keydown', (event) => event.stopPropagation());
    this.el.addEventListener('close', () => this.onClosed());
    this.el.addEventListener('scroll', () => this.tip.hide(), true);
  }

  /** Whether the window is open. */
  get isOpen(): boolean {
    return this.el.open;
  }

  /** Opens the window on today and loads the numbers. */
  open(): void {
    if (this.el.open) return;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Always opens on today (the page may have stayed open overnight).
    this.day = null;
    this.el.showModal();
    this.button.setAttribute('aria-expanded', 'true');
    void this.load(true);
  }

  /** Closes the window. */
  close(): void {
    if (this.el.open) this.el.close();
  }

  /** Opens the window when closed and closes it when open. */
  toggle(): void {
    if (this.el.open) this.close();
    else this.open();
  }

  /** The demo was turned on or off with the window open: reloads (the default source changes). */
  render(): void {
    const demo = this.ctx.store.snapshot?.meta.demo;
    if (demo === this.demoSeen) return;
    const changed = this.demoSeen !== undefined;
    this.demoSeen = demo;
    if (changed && this.el.open && !this.ctx.store.mock) void this.load(true);
  }

  /** Window closed: cancels pending loads and the refresh, and gives the focus back to what opened it. */
  private onClosed(): void {
    this.loadSeq++;
    this.stopTimer();
    this.tip.hide();
    this.button.setAttribute('aria-expanded', 'false');
    if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
    this.opener = null;
  }

  /** The user picked another day. */
  private pickDay(day: string): void {
    this.day = day;
    // Changing the day does not change the source: whoever looks at the demo stays on the demo.
    this.sourcePref ??= this.data?.source;
    void this.load(false);
  }

  /** The user picked the demo or the real data. */
  private pickSource(source: StatsSource): void {
    if (this.data?.source === source) return;
    this.sourcePref = source;
    const list = source === 'demo' ? this.days?.demoDays : this.days?.days;
    if (this.day && list && !list.includes(this.day)) this.day = null;
    void this.load(false);
  }

  // ---------------------------------------------------------------- data

  /** Loads the list of days (when asked) and the numbers of the chosen day, then draws them. */
  private async load(withDays: boolean): Promise<void> {
    const seq = ++this.loadSeq;
    this.stopTimer();
    this.loading = true;
    this.renderStatus();
    try {
      if (!(await this.refreshDays(withDays, seq)) || !this.days) return;
      const response = await this.source.day(this.day ?? this.days.today, this.timeZone, this.sourcePref);
      if (seq !== this.loadSeq) return;
      this.data = response;
      this.day = response.stats.day;
      this.error = null;
      this.renderAll();
    } catch (err) {
      if (seq === this.loadSeq) this.showLoadError(err);
    } finally {
      if (seq === this.loadSeq) this.finishLoad();
    }
  }

  /** Fetches the list of days when asked (or when there is none yet); false when a newer load superseded this one. */
  private async refreshDays(withDays: boolean, seq: number): Promise<boolean> {
    if (!withDays && this.days) return true;
    const days = await this.source.days(this.timeZone);
    if (seq !== this.loadSeq) return false;
    this.days = days;
    // The demo was turned off: back to the default.
    if (this.sourcePref === 'demo' && !days.demoAvailable) this.sourcePref = undefined;
    return true;
  }

  /** A load failed: shows the message, announces it and puts the picker back on the day that is on screen. */
  private showLoadError(err: unknown): void {
    this.error = err instanceof Error ? err.message : String(err);
    this.ctx.announce(tr('Não foi possível carregar as estatísticas do dia.'));
    if (!this.data) return;
    this.day = this.data.stats.day;
    this.controls.render(this.data, this.days);
  }

  /** A load ended: updates the status line and schedules the next refresh when it applies. */
  private finishLoad(): void {
    this.loading = false;
    this.renderStatus();
    if (shouldRefresh(this.el.open, this.day ?? '', this.data?.today ?? ''))
      this.timer = setTimeout(() => void this.load(true), REFRESH_MS);
  }

  private stopTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // ---------------------------------------------------------------- drawing

  /** The status line: loading, error, or when the numbers were updated. */
  private renderStatus(): void {
    this.el.classList.toggle('is-loading', this.loading && !!this.data);
    setHidden(this.retry, !this.error);
    if (this.error) setText(this.statusText, tr('Não foi possível carregar as estatísticas ({0}).', [this.error]));
    else if (this.loading && !this.data) setText(this.statusText, tr('Carregando…'));
    else if (this.data) {
      const today = this.data.stats.day === this.data.today;
      setText(this.statusText, today ? tr('Atualizado às {0} · atualiza a cada 30 s', [formatClock(this.data.serverTime)]) : '');
    }
  }

  /** Redraws the controls and the content, keeping the focus of whoever navigates by keyboard. */
  private renderAll(): void {
    const response = this.data;
    if (!response) return;
    this.controls.render(response, this.days);
    // Redoing the content must not take the focus from whoever navigates by keyboard.
    const focusKey = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-focus-key]')?.dataset.focusKey;
    this.tip.hide();
    this.content.replaceChildren(...daySections(response, this.sectionEnv(), (status) => this.toggleStatus(status)));
    if (focusKey) this.content.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  /** What the sections read from the panel, and the actions they call back. */
  private sectionEnv(): DaySectionEnv {
    return {
      visible: this.visible,
      tables: this.tables,
      narrow: this.ctx.isNarrow(),
      tip: this.tip,
      toggleTable: (table) => this.toggleTable(table),
      isCodexAccount: (id) => this.isCodexAccount(id),
    };
  }

  /** Turns a status on or off in the charts (at least one always stays). */
  private toggleStatus(status: TimedStatus): void {
    if (this.visible.has(status)) {
      if (this.visible.size === 1) return;
      this.visible.delete(status);
    } else this.visible.add(status);
    this.renderAll();
  }

  /** Flips a card between chart and table. */
  private toggleTable(table: TableKey): void {
    if (this.tables.has(table)) this.tables.delete(table);
    else this.tables.add(table);
    this.renderAll();
  }

  /** Codex account: the snapshot says; for an account that already left, the look of the id (".codex"). */
  private isCodexAccount(id: string): boolean {
    return accountProvider(this.ctx.account(id), id) === 'codex';
  }
}
