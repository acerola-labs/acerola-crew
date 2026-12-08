// One meter of a usage card (label, bar, percentage and reset) and the list of meters of a card.
import { tr } from '../../../shared/i18n.module';
import { h, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom.component';
import { usageLevel, type UsageWindowView } from './format.module';
import type { UsageMeter } from './usage-meters.module';

/** The parts of a meter that change after it is built. */
export interface Meter {
  el: HTMLElement;
  labelLong: HTMLElement;
  labelShort: HTMLElement;
  bar: HTMLElement;
  pct: HTMLElement;
  reset: HTMLElement;
  resetLong: HTMLElement;
  resetShort: HTMLElement;
}

/** The labels a meter is built with. */
export interface MeterLabels {
  /** Label next to the bar. */
  long: string;
  /** Label for narrow cards. */
  short: string;
  /** Accessible name of the meter. */
  title: string;
}

/** Creates a meter with its labels (the numbers come with `updateMeter`). */
export function createMeter(labels: MeterLabels): Meter {
  const bar = h('span', { class: 'ui-meter__bar' }, h('span', { class: 'ui-meter__fill' }));
  const pct = h('span', { class: 'ui-meter__pct' });
  const resetLong = h('span', { class: 'ui-meter__reset-long' });
  const resetShort = h('span', { class: 'ui-meter__reset-short' });
  const reset = h('span', { class: 'ui-meter__reset' }, resetLong, resetShort);
  const labelLong = h('span', { class: 'ui-meter__label-long', text: labels.long });
  const labelShort = h('span', { class: 'ui-meter__label-short', text: labels.short, attrs: { 'aria-hidden': 'true' } });
  const label = h('span', { class: 'ui-meter__label' }, labelLong, labelShort);
  const element = h('div', { class: 'ui-meter', role: 'img', attrs: { 'aria-label': labels.title } }, label, bar, pct, reset);
  return { el: element, labelLong, labelShort, bar, pct, reset, resetLong, resetShort };
}

/** A window without a usable percentage: no data at all, or one that renewed after the last reading. */
function showWithoutNumbers(meter: Meter, view: UsageWindowView | null, windowName: string): void {
  setVariant(meter.el, 'is-', 'none');
  meter.el.classList.remove('is-zero');
  meter.el.classList.toggle('is-renewed', !!view?.renewed);
  setStyleVar(meter.bar, '--pct', '0');
  setText(meter.pct, '—');
  setText(meter.resetLong, view?.renewed ? tr('↻ renovada') : '');
  setText(meter.resetShort, '');
  const text = view ? `${windowName}: ${view.summary}` : tr('{0}: sem dados', [windowName]);
  setAttr(meter.el, 'aria-label', text);
  setTitle(
    meter.el,
    view?.renewed ? tr('{0}: a janela já renovou depois da última leitura; o uso atual é desconhecido.', [windowName]) : text,
  );
}

/** A window with a percentage: the bar, the level color and the reset. */
function showWithNumbers(meter: Meter, view: UsageWindowView, pct: number, windowName: string): void {
  meter.el.classList.remove('is-renewed');
  setVariant(meter.el, 'is-', usageLevel(pct));
  meter.el.classList.toggle('is-zero', pct === 0);
  setStyleVar(meter.bar, '--pct', String(pct));
  setText(meter.pct, `${pct}%`);
  setText(meter.resetLong, view.reset ? `↻ ${view.reset}` : '');
  setText(meter.resetShort, view.resetShort ? `↻${view.resetShort}` : '');
  setAttr(meter.el, 'aria-label', `${windowName}: ${view.summary}`);
  setTitle(meter.el, `${windowName}: ${view.summary}`);
}

/** Updates a meter with the view of its window. */
function updateMeter(meter: Meter, view: UsageWindowView | null, windowName: string): void {
  if (!view || view.pct === null) showWithoutNumbers(meter, view, windowName);
  else showWithNumbers(meter, view, view.pct, windowName);
}

/**
 * One meter per window, in order: reuses the card's own (the same card follows the account between updates), creates the
 * missing ones and hides the extra ones (the account that had two windows and now has one).
 */
export function syncMeters(box: HTMLElement, pool: Meter[], meters: UsageMeter[]): void {
  while (pool.length < meters.length) {
    const meter = createMeter({ long: '', short: '', title: '' });
    pool.push(meter);
    box.append(meter.el);
  }
  pool.forEach((meter, index) => {
    const spec = meters[index];
    setHidden(meter.el, !spec);
    if (!spec) return;
    setText(meter.labelLong, spec.long);
    setText(meter.labelShort, spec.short);
    updateMeter(meter, spec.view, spec.name);
  });
}
