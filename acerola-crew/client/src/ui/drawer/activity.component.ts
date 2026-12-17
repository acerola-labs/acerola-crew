// "Now" section of the agent view (current activity) and the message section (reply card plus message box).
import type { AgentInfo } from '../../../../shared/types.type';
import { MessageComposer } from '../composer/composer.component';
import type { UiContext } from '../context.type';
import { section } from './parts.component';
import { h, setHidden, setText } from '../dom.component';
import { formatDuration, relativeTime } from '../format.module';
import { activityFallback } from '../model.module';
import { ReplyCard } from '../reply.component';
import { tr } from '../../../../shared/i18n.module';

/** An activity text that already says how long it took ("Concluiu em 33s"). */
const DURATION_IN_TEXT = /\d\s?(?:ms|s|min|h)\b/;

/** The "Now" section: icon, text, time and the collapsible detail. */
export class NowSection {
  /** The section element. */
  readonly el: HTMLElement;
  private readonly icon = h('span', { class: 'ui-now__icon', attrs: { 'aria-hidden': 'true' } });
  private readonly text = h('span', { class: 'ui-now__text' });
  private readonly time = h('span', { class: 'ui-now__time' });
  private readonly detail = h('pre', { class: 'ui-mono' });
  private readonly details = h('details', { class: 'ui-now__details' }, h('summary', { text: tr('Detalhes') }), this.detail);

  constructor() {
    this.el = section(
      tr('Agora'),
      h('div', { class: 'ui-now' }, this.icon, h('div', { class: 'ui-now__body' }, this.text, this.time)),
      this.details,
    ).el;
  }

  /** Collapses the detail (another agent was selected). */
  collapse(): void {
    this.details.open = false;
  }

  /** Redraws the current activity. */
  render(agent: AgentInfo, now: number): void {
    const activity = agent.activity;
    setText(this.icon, activity?.icon ?? '·');
    setText(this.text, activity?.text ?? activityFallback(agent));
    // The duration only shows when the text does not carry it yet ("Concluiu em 33s" already says how long it took).
    const showDuration = !!activity?.durationMs && activity.kind !== 'done' && !DURATION_IN_TEXT.test(activity.text);
    const took = showDuration ? ` · levou ${formatDuration(activity!.durationMs!)}` : '';
    setText(this.time, activity ? `${relativeTime(activity.at, now)}${took}` : '');
    this.text.classList.toggle('is-error', !!activity?.error);
    const detail = activity?.detail ?? '';
    setHidden(this.details, !detail);
    setText(this.detail, detail);
  }
}

/** The "Send message" section: the end-of-turn reply card above the message box. */
export class MessageSection {
  /** The section element. */
  readonly el: HTMLElement;
  private readonly composer: MessageComposer;
  /** End-of-turn question with answer buttons (ui/reply.component.ts), above the message box. */
  private readonly reply: ReplyCard;

  constructor(ctx: UiContext) {
    this.composer = new MessageComposer(ctx, 'drawer');
    this.reply = new ReplyCard(() => ctx.invalidate(), this.composer, 'drawer');
    const messages = section(tr('Mandar mensagem'), this.reply.el, this.composer.el);
    // On a phone the box sticks to the bottom of the drawer while the conversation scrolls (styles.css, .ui-sec--msg).
    messages.el.classList.add('ui-sec--msg');
    this.el = messages.el;
  }

  /** Redraws: only main agents that are present (with the feature on and the page local; without the plugin, the hint). */
  render(agent: AgentInfo, live: AgentInfo | undefined, id: string): void {
    setHidden(this.el, this.composer.render(live, id) === 'off');
    // After the box: the buttons only count when it is ready to send.
    this.reply.render(live ? agent : undefined);
  }
}
