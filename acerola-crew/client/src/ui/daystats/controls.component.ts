// "Meu dia": the head of the window (title, demo badge, day picker, source picker and close button).
import type { DayStatsResponse, StatsDaysResponse, StatsSource } from '../../../../shared/daystats.module';
import { tr } from '../../../../shared/i18n.module';
import { dayLabel } from './model.module';
import { h, iconButton, setAttr, setHidden } from '../dom.component';
import { ICONS } from '../icons/icons.module';

/** What the controls call back when the user acts on them. */
export interface DayControlsActions {
  pickDay: (day: string) => void;
  pickSource: (source: StatsSource) => void;
  close: () => void;
}

/** The head of the "Meu dia" window. */
export class DayControls {
  /** The head element, ready to go into the window. */
  readonly el: HTMLElement;
  private readonly select: HTMLSelectElement;
  private readonly sourceGroup: HTMLElement;
  private readonly demoOption: HTMLButtonElement;
  private readonly realOption: HTMLButtonElement;
  private readonly badge: HTMLElement;

  constructor(actions: DayControlsActions) {
    this.select = h('select', {
      class: 'ui-day__select',
      attrs: { 'aria-label': tr('Dia') },
      on: { change: () => actions.pickDay(this.select.value) },
    });
    this.demoOption = h('button', {
      class: 'ui-seg__opt',
      type: 'button',
      role: 'radio',
      text: tr('Demonstração'),
      on: { click: () => actions.pickSource('demo') },
    });
    this.realOption = h('button', {
      class: 'ui-seg__opt',
      type: 'button',
      role: 'radio',
      text: tr('Dados reais'),
      on: { click: () => actions.pickSource('real') },
    });
    this.sourceGroup = h(
      'div',
      { class: 'ui-seg ui-day__source', role: 'radiogroup', hidden: true, attrs: { 'aria-label': tr('Dados exibidos') } },
      this.demoOption,
      this.realOption,
    );
    this.badge = h('span', {
      class: 'ui-day__badge',
      text: tr('demonstração'),
      title: tr('Números fictícios do modo demonstração'),
      hidden: true,
    });
    this.el = this.buildHead(iconButton(ICONS.close, tr('Fechar (Esc)'), actions.close, 'ui-icon-btn--sm'));
  }

  /** The head element: title with the badge, the pickers and the close button. */
  private buildHead(close: HTMLElement): HTMLElement {
    return h(
      'div',
      { class: 'ui-dialog__head ui-day__head' },
      h('div', { class: 'ui-day__title' }, h('h2', { text: tr('Meu dia'), attrs: { id: 'ui-day-title' } }), this.badge),
      h('div', { class: 'ui-day__controls' }, this.select, this.sourceGroup),
      close,
    );
  }

  /** Shows the demo badge, the source picker and the day picker for a response. */
  render(response: DayStatsResponse, days: StatsDaysResponse | null): void {
    const demo = response.source === 'demo';
    setHidden(this.badge, !demo);
    setHidden(this.sourceGroup, !response.demoAvailable);
    setAttr(this.demoOption, 'aria-checked', String(demo));
    setAttr(this.realOption, 'aria-checked', String(!demo));
    const list = (demo ? days?.demoDays : days?.days) ?? [response.today];
    const options = list.includes(response.stats.day) ? list : [response.stats.day, ...list];
    this.select.replaceChildren(
      ...options.map((day) =>
        h('option', { text: dayLabel(day, response.today), attrs: { value: day, selected: day === response.stats.day } }),
      ),
    );
    this.select.value = response.stats.day;
    this.select.disabled = options.length < 2;
  }
}
