// "Meu dia": the highlight tiles at the top of the panel and the legend that turns each status on and off in every chart.
import { TIMED_STATUSES, type TimedStatus } from '../../../shared/daystats.module';
import { tr } from '../../../shared/i18n.module';
import type { Highlights } from './daystats-highlights.module';
import { STATUS_TEXT, type Visible } from './daystats-status.module';
import { h } from './dom.component';

/** What a small highlight tile shows. */
interface TileSpec {
  label: string;
  value: string;
  sub: string;
  /** Tooltip of the tile. */
  title?: string;
  /** Status whose color key goes before the label. */
  status?: TimedStatus;
}

/** The big tile: the time waiting for the user, with the longest wait. */
function heroTile(highlight: Highlights): HTMLElement {
  const swatch = h('span', { class: 'ui-day__swatch is-waiting', attrs: { 'aria-hidden': 'true' } });
  return h(
    'div',
    { class: 'ui-day__hero' },
    h('p', { class: 'ui-day__kpi-label' }, swatch, h('span', { text: tr('Esperando você') })),
    h('p', { class: 'ui-day__hero-value', text: highlight.waiting }),
    h('p', { class: 'ui-day__kpi-sub', text: highlight.waits }),
    highlight.longest
      ? h(
          'p',
          { class: 'ui-day__kpi-sub' },
          h('span', { class: 'ui-day__muted', text: tr('Maior espera: ') }),
          h('strong', { text: highlight.longest }),
        )
      : null,
    highlight.wall ? h('p', { class: 'ui-day__kpi-sub', text: highlight.wall }) : null,
  );
}

/** A small highlight tile. */
function tile(spec: TileSpec): HTMLElement {
  const key = spec.status ? h('span', { class: `ui-day__swatch is-${spec.status}`, attrs: { 'aria-hidden': 'true' } }) : null;
  return h(
    'div',
    { class: 'ui-day__kpi', title: spec.title },
    h('p', { class: 'ui-day__kpi-label' }, key, h('span', { text: spec.label })),
    h('p', { class: 'ui-day__kpi-value', text: spec.value }),
    h('p', { class: 'ui-day__kpi-sub', text: spec.sub }),
  );
}

/** Highlights: the time waiting for the user in evidence, with the longest wait; the others in smaller tiles. */
export function kpisSection(highlight: Highlights): HTMLElement {
  return h(
    'section',
    { class: 'ui-day__kpis', attrs: { 'aria-label': tr('Destaques do dia') } },
    heroTile(highlight),
    tile({ label: tr('Trabalhando'), value: highlight.working, sub: tr('soma do tempo de todos os agentes'), status: 'working' }),
    tile({ label: tr('Sessões'), value: highlight.sessions, sub: highlight.subagents }),
    tile({ label: tr('Pedidos'), value: highlight.prompts, sub: highlight.activity }),
    tile({ label: 'Tokens', value: highlight.tokens, sub: highlight.tokensDetail }),
    tile({ label: tr('Custo'), value: highlight.cost, sub: highlight.costHint, title: highlight.costHint }),
  );
}

/** The legend button of one status. */
function legendKey(status: TimedStatus, visible: Visible, onToggle: (status: TimedStatus) => void): HTMLElement {
  const shown = visible.has(status);
  return h(
    'button',
    {
      class: `ui-day__key${shown ? '' : ' is-off'}`,
      type: 'button',
      title: shown ? tr('Esconder “{0}” dos gráficos', [STATUS_TEXT[status]]) : tr('Mostrar “{0}” nos gráficos', [STATUS_TEXT[status]]),
      attrs: { 'aria-pressed': String(shown), 'data-focus-key': `key:${status}` },
      on: { click: () => onToggle(status) },
    },
    h('span', { class: `ui-day__swatch is-${status}`, attrs: { 'aria-hidden': 'true' } }),
    h('span', { text: STATUS_TEXT[status] }),
  );
}

/** The single legend of the status charts: each item turns the status on or off in all of them (the scales are redone). */
export function legendSection(visible: Visible, onToggle: (status: TimedStatus) => void): HTMLElement {
  return h(
    'div',
    { class: 'ui-day__legend', role: 'group', attrs: { 'aria-label': tr('Status nos gráficos (clique para mostrar ou esconder)') } },
    ...TIMED_STATUSES.map((status) => legendKey(status, visible, onToggle)),
  );
}
