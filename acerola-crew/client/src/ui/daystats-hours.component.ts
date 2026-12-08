// "Meu dia": the per-hour card, with one stacked column per hour of the day (keyboard navigable) or the table that mirrors it.
import type { DayStatsResponse } from '../../../shared/daystats.module';
import { tr } from '../../../shared/i18n.module';
import { createCard, createTable } from './daystats-card.component';
import type { DaySectionEnv } from './daystats-env.type';
import { axisLabel, hourColumns, type AxisScale, type HourColumn } from './daystats-model.module';
import { statusTable } from './daystats-rows.module';
import { statusTipRows } from './daystats-tip.component';
import { h } from './dom.component';

/** Hour labels on the X axis every this many hours on a wide screen, and on a narrow one. */
const WIDE_LABEL_EVERY = 3;
const NARROW_LABEL_EVERY = 6;
const PERCENT = 100;

/** The title of the tooltip of a column: the hour range, plus whether it is the current or a coming hour. */
function columnTipTitle(column: HourColumn): string {
  if (column.now) return `${column.range}${tr(' · agora')}`;
  return `${column.range}${column.future ? tr(' · ainda não chegou') : ''}`;
}

/** One stacked column of the chart. */
function columnElement(column: HourColumn, tabbable: boolean, env: DaySectionEnv): HTMLElement {
  const stack = h(
    'span',
    { class: 'ui-day__stack' },
    ...column.segments.map((segment) =>
      h('span', { class: `ui-day__seg is-${segment.status}`, style: `height:${segment.pct}%`, attrs: { 'data-status': segment.status } }),
    ),
  );
  const element = h(
    'div',
    {
      class: `ui-day__col${column.now ? ' is-now' : ''}`,
      role: 'listitem',
      tabIndex: tabbable ? 0 : -1,
      attrs: { 'aria-label': `${column.label}${column.now ? tr(' (agora)') : ''}`, 'data-focus-key': `hour:${column.t}` },
    },
    stack,
  );
  // The tip comes out of the top of the painted column (not the top of the chart).
  env.tip.bind(element, {
    title: () => columnTipTitle(column),
    rows: () => (column.future ? [] : statusTipRows(column.ms, env.visible, column.total)),
    anchor: () => stack.lastElementChild ?? stack,
  });
  return element;
}

/** The next index for a key on the column list (-2 when the key does nothing). */
function nextColumnIndex(key: string, current: number, count: number): number {
  const targets = new Map([
    ['ArrowRight', current + 1],
    ['ArrowLeft', current - 1],
    ['Home', 0],
    ['End', count - 1],
  ]);
  return targets.get(key) ?? -2;
}

/** Arrows, Home and End between the columns (only one is on the Tab order). */
function moveFocus(event: KeyboardEvent, list: HTMLElement): void {
  const items = [...list.children] as HTMLElement[];
  const current = items.indexOf(document.activeElement as HTMLElement);
  if (current < 0) return;
  const next = nextColumnIndex(event.key, current, items.length);
  if (next === -2) return;
  event.preventDefault();
  const target = items[Math.max(0, Math.min(items.length - 1, next))];
  items.forEach((item) => (item.tabIndex = item === target ? 0 : -1));
  target.focus();
}

/** The chart: grid lines with the axis labels, the columns and the X axis. */
function chartBody(columns: HourColumn[], axis: AxisScale, env: DaySectionEnv): HTMLElement[] {
  const grid = h(
    'div',
    { class: 'ui-day__grid', attrs: { 'aria-hidden': 'true' } },
    ...axis.ticks.map((tick) =>
      h(
        'span',
        { class: 'ui-day__gridline', style: `bottom:${(tick / axis.max) * PERCENT}%` },
        h('span', { class: 'ui-day__tick', text: axisLabel(tick) }),
      ),
    ),
  );
  const list = h('div', {
    class: 'ui-day__cols',
    role: 'list',
    attrs: { 'aria-label': tr('Tempo de agentes por hora (setas para navegar)') },
  });
  const nowIndex = columns.findIndex((column) => column.now);
  const tabbable = nowIndex < 0 ? 0 : nowIndex;
  columns.forEach((column, index) => list.append(columnElement(column, index === tabbable, env)));
  list.addEventListener('keydown', (event) => moveFocus(event, list));
  const axisX = h(
    'div',
    { class: 'ui-day__xaxis', attrs: { 'aria-hidden': 'true' } },
    ...columns.map((column) =>
      h('span', {
        class: `ui-day__xlabel${column.now ? ' is-now' : ''}`,
        text: column.tick || (column.now && !env.narrow) ? `${column.hour}h` : '',
      }),
    ),
  );
  return [h('div', { class: 'ui-day__plot' }, grid, list), axisX];
}

/** The per-hour card. */
export function hoursCard(response: DayStatsResponse, env: DaySectionEnv): HTMLElement {
  const { columns, axis } = hourColumns(
    response.stats.hours,
    env.visible,
    response.serverTime,
    env.narrow ? NARROW_LABEL_EVERY : WIDE_LABEL_EVERY,
  );
  const card = createCard({
    key: 'hours',
    title: tr('Por hora'),
    sub: tr('Tempo de agentes em cada hora do dia'),
    table: 'hours',
    tables: env.tables,
    onToggleTable: env.toggleTable,
  });
  if (card.showTable) {
    const table = statusTable(columns, (column) => column.range, env.visible);
    card.body.append(createTable([tr('Hora'), ...table.head], table.rows, tr('Tempo de agentes por hora')));
    return card.el;
  }
  card.body.append(...chartBody(columns, axis, env));
  return card.el;
}
