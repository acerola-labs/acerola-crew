// "Meu dia": the frame every chart card shares (title, subtitle, "see table" toggle) and the accessible table that mirrors a chart.
import { tr } from '../../../../shared/i18n.module';
import { h } from '../dom.component';

/** The charts that can be shown as a table instead. */
export type TableKey = 'rooms' | 'hours';

/** What a chart card needs to be built. */
export interface CardSpec {
  /** Short key of the card (part of its id and class). */
  key: string;
  title: string;
  sub: string;
  /** Which table the card can switch to (none: the card has no toggle). */
  table?: TableKey;
  /** The tables currently shown instead of the chart. */
  tables: ReadonlySet<TableKey>;
  /** Called when the user flips a card between chart and table. */
  onToggleTable: (table: TableKey) => void;
}

/** A built card: its element, the body to fill and whether the table is showing. */
export interface Card {
  el: HTMLElement;
  body: HTMLElement;
  showTable: boolean;
}

/** The "see table" / "see chart" button of a card. */
function tableToggle(table: TableKey, showTable: boolean, onToggleTable: (table: TableKey) => void): HTMLElement {
  return h('button', {
    class: 'ui-link-btn ui-day__table-btn',
    type: 'button',
    text: showTable ? tr('Ver gráfico') : tr('Ver tabela'),
    attrs: { 'aria-pressed': String(showTable), 'data-focus-key': `table:${table}` },
    on: { click: () => onToggleTable(table) },
  });
}

/** Creates a chart card frame. */
export function createCard(spec: CardSpec): Card {
  const showTable = !!spec.table && spec.tables.has(spec.table);
  const toggle = spec.table ? tableToggle(spec.table, showTable, spec.onToggleTable) : null;
  const body = h('div', { class: 'ui-day__card-body' });
  const element = h(
    'section',
    { class: `ui-day__card ui-day__card--${spec.key}`, attrs: { 'aria-labelledby': `ui-day-${spec.key}` } },
    h(
      'div',
      { class: 'ui-day__card-head' },
      h(
        'div',
        {},
        h('h3', { text: spec.title, attrs: { id: `ui-day-${spec.key}` } }),
        h('p', { class: 'ui-day__card-sub', text: spec.sub }),
      ),
      toggle,
    ),
    body,
  );
  return { el: element, body, showTable };
}

/** A table row: a header cell for the name, then number cells. */
function tableRow(cells: string[]): HTMLElement {
  return h(
    'tr',
    {},
    ...cells.map((cell, index) => (index ? h('td', { class: 'is-num', text: cell }) : h('th', { text: cell, attrs: { scope: 'row' } }))),
  );
}

/** The accessible table that mirrors a chart. */
export function createTable(head: string[], rows: string[][], caption: string): HTMLElement {
  return h(
    'div',
    { class: 'ui-day__table-wrap' },
    h(
      'table',
      { class: 'ui-day__table' },
      h('caption', { class: 'ui-sr', text: caption }),
      h(
        'thead',
        {},
        h('tr', {}, ...head.map((cell, index) => h('th', { text: cell, attrs: { scope: 'col', class: index ? 'is-num' : undefined } }))),
      ),
      h('tbody', {}, ...rows.map(tableRow)),
    ),
  );
}
