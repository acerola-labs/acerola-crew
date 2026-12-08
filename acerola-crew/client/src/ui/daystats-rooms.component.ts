// "Meu dia": the per-project card, with one thin stacked bar per project (or the table that mirrors it).
import { tr } from '../../../shared/i18n.module';
import { createCard, createTable } from './daystats-card.component';
import type { DaySectionEnv } from './daystats-env.type';
import { statusTable, type RoomRow } from './daystats-rows.module';
import { statusTipRows } from './daystats-tip.component';
import { visibleTotal } from './daystats-status.module';
import { h } from './dom.component';

/** One bar of the chart: name, waiting and total times, then the stacked track. */
function roomBar(row: RoomRow, env: DaySectionEnv): HTMLElement {
  const track = h(
    'span',
    { class: 'ui-day__track' },
    ...row.segments.map((segment) =>
      h('span', { class: `ui-day__seg is-${segment.status}`, style: `width:${segment.pct}%`, attrs: { 'data-status': segment.status } }),
    ),
  );
  const item = h(
    'li',
    { class: 'ui-day__bar', tabIndex: 0, attrs: { 'aria-label': row.label, 'data-focus-key': `room:${row.id}` } },
    h(
      'span',
      { class: 'ui-day__bar-head' },
      h('span', { class: 'ui-day__bar-name', text: row.name, title: row.id }),
      h(
        'span',
        { class: 'ui-day__bar-value' },
        env.visible.has('waiting') ? h('strong', { text: row.waiting }) : null,
        h('span', { class: 'ui-day__muted', text: row.totalText }),
      ),
    ),
    track,
  );
  env.tip.bind(item, { title: () => row.name, rows: () => statusTipRows(row.ms, env.visible, visibleTotal(row.ms, env.visible)) });
  return item;
}

/** The per-project card. */
export function roomsCard(rows: RoomRow[], env: DaySectionEnv): HTMLElement {
  const card = createCard({
    key: 'rooms',
    title: tr('Por projeto'),
    sub: tr('Ordenado pelo tempo esperando você'),
    table: 'rooms',
    tables: env.tables,
    onToggleTable: env.toggleTable,
  });
  if (!rows.length) {
    card.body.append(h('p', { class: 'ui-day__muted', text: tr('Nenhum projeto com tempo neste dia.') }));
    return card.el;
  }
  if (card.showTable) {
    const table = statusTable(rows, (row) => row.name, env.visible);
    card.body.append(createTable([tr('Projeto'), ...table.head], table.rows, tr('Tempo de agentes por projeto')));
    return card.el;
  }
  card.body.append(h('ul', { class: 'ui-day__bars' }, ...rows.map((row) => roomBar(row, env))));
  return card.el;
}
