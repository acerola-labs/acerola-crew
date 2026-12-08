// "Meu dia": the tooltip shared by the columns and the bars (shown on hover and on focus).
import { TIMED_STATUSES, type StatusMs, type TimedStatus } from '../../../shared/daystats.module';
import { formatAgentTime, STATUS_TEXT, type Visible } from './daystats-status.module';
import { h } from './dom.component';

/** One line of the tooltip. */
export interface TipRow {
  status?: TimedStatus;
  label: string;
  value: string;
}

/** What a tooltip needs to know about the element it is bound to. */
export interface TipBinding {
  /** Title of the tooltip. */
  title: () => string;
  /** Lines of the tooltip. */
  rows: () => TipRow[];
  /** The element the tooltip points at (default: the bound element). */
  anchor?: () => Element;
}

/** Distance in px kept between the tooltip and the edges of the window, and between the tooltip and its anchor. */
const TIP_GAP = 8;

/** The lines of a tooltip for a time breakdown: one per visible non-empty status, then the total. */
export function statusTipRows(statusMs: StatusMs, visible: Visible, total: number): TipRow[] {
  return [
    ...TIMED_STATUSES.filter((status) => visible.has(status) && statusMs[status] > 0).map((status) => ({
      status,
      label: STATUS_TEXT[status],
      value: formatAgentTime(statusMs[status]),
    })),
    { label: 'Total', value: formatAgentTime(total) },
  ];
}

/** The status of the segment under the pointer, if any. */
function statusOf(target: EventTarget | null): TimedStatus | undefined {
  const status = target instanceof HTMLElement ? target.dataset.status : undefined;
  return status && (TIMED_STATUSES as readonly string[]).includes(status) ? (status as TimedStatus) : undefined;
}

/** The floating tooltip of the panel. */
export class DayTip {
  readonly el: HTMLElement;

  /** `host` gives the panel window: the tooltip is positioned inside its box. */
  constructor(private readonly host: () => HTMLElement) {
    this.el = h('div', { class: 'ui-day__tip', role: 'tooltip', hidden: true, attrs: { 'aria-hidden': 'true' } });
  }

  /** Shows the tooltip while the pointer or the focus is on `target`. */
  bind(target: HTMLElement, binding: TipBinding): void {
    const anchor = binding.anchor ?? (() => target);
    const show = (highlight?: TimedStatus) => this.show(anchor(), binding.title(), binding.rows(), highlight);
    target.addEventListener('pointerenter', (event) => show(statusOf(event.target)));
    target.addEventListener('pointermove', (event) => show(statusOf(event.target)));
    target.addEventListener('pointerleave', () => this.hide());
    target.addEventListener('focus', () => show());
    target.addEventListener('blur', () => this.hide());
  }

  /** Hides the tooltip. */
  hide(): void {
    this.el.hidden = true;
  }

  /** Fills the tooltip and places it above the anchor (below it when there is no room). */
  private show(anchor: Element, title: string, rows: TipRow[], highlight?: TimedStatus): void {
    this.el.replaceChildren(h('p', { class: 'ui-day__tip-title', text: title }), ...rows.map((row) => this.rowElement(row, highlight)));
    this.el.hidden = false;
    this.place(anchor);
  }

  /** One line of the tooltip: color key, value and label. */
  private rowElement(row: TipRow, highlight?: TimedStatus): HTMLElement {
    const marked = row.status && row.status === highlight ? ' is-hl' : '';
    const total = row.status ? '' : ' is-total';
    return h(
      'p',
      { class: `ui-day__tip-row${marked}${total}` },
      h('span', { class: `ui-day__tip-key${row.status ? ` is-${row.status}` : ''}`, attrs: { 'aria-hidden': 'true' } }),
      h('strong', { text: row.value }),
      h('span', { text: row.label }),
    );
  }

  /** Positions the tooltip centered on the anchor, kept inside the window box. */
  private place(anchor: Element): void {
    const box = this.host().getBoundingClientRect();
    const anchorBox = anchor.getBoundingClientRect();
    const tipBox = this.el.getBoundingClientRect();
    const left = Math.min(
      Math.max(TIP_GAP, anchorBox.left - box.left + anchorBox.width / 2 - tipBox.width / 2),
      box.width - tipBox.width - TIP_GAP,
    );
    let top = anchorBox.top - box.top - tipBox.height - TIP_GAP;
    if (top < TIP_GAP) top = anchorBox.bottom - box.top + TIP_GAP;
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
  }
}
