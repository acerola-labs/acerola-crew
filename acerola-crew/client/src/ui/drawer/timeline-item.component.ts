// One row of a timeline list (agent timeline and room feed): icon, text and relative time.
import type { Activity } from '../../../../shared/types.type';
import { h, setAttr, setText, setTitle } from '../dom.component';
import { formatClock, relativeTime } from '../format.module';
import { shellDoneKind } from '../model.module';

/** Creates an empty timeline row. */
export function createTimelineItem(): HTMLElement {
  return h(
    'li',
    { class: 'ui-tl' },
    h('span', { class: 'ui-tl__icon', attrs: { 'aria-hidden': 'true' } }),
    h('span', { class: 'ui-tl__text' }),
    h('time', { class: 'ui-tl__time' }),
  );
}

/** Fills a timeline row; `who` prefixes the text in the room feed. */
export function updateTimelineItem(item: HTMLElement, activity: Activity, now: number, who?: string): void {
  const [icon, text, time] = item.children as unknown as HTMLElement[];
  setText(icon, activity.icon);
  setText(text, who ? `${who}: ${activity.text}` : activity.text);
  setText(time, relativeTime(activity.at, now));
  setAttr(time, 'datetime', new Date(activity.at).toISOString());
  setTitle(item, `${formatClock(activity.at)} · ${activity.text}${activity.detail ? `\n${activity.detail}` : ''}`);
  item.classList.toggle('is-error', !!activity.error);
  const done = shellDoneKind(activity);
  item.classList.toggle('is-shell-ok', done === 'ok');
  item.classList.toggle('is-shell-fail', done === 'fail');
}
