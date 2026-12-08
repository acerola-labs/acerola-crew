// Timeline section of the agent view: the agent's long history (fetched from the server) merged with the recent
// activities of the snapshot, newest first, with "Show more" and "Show less".
import type { Activity, AgentInfo } from '../../../shared/types.type';
import type { UiContext } from './context.type';
import { section } from './drawer-parts.component';
import { createTimelineItem, updateTimelineItem } from './drawer-timeline-item.component';
import { h, KeyedList, setHidden, setText } from './dom.component';
import { mergeHistory } from './model.module';
import { tr } from '../../../shared/i18n.module';

/** Timeline items shown at first; "Show more" adds this many again. */
const TIMELINE_STEP = 15;
const HISTORY_LIMIT = 200;

/** The agent timeline. */
export class AgentTimeline {
  /** The section element. */
  readonly el: HTMLElement;
  private id = '';
  private history: Activity[] = [];
  private historyRequest = 0;
  /** Rises when switching live to replay or rewinding: the answer of the previous generation does not enter. */
  private historyGeneration = 0;
  /** Source and instant of the last timeline (to notice a switch or a rewind). */
  private historyReplay = false;
  private historyAt = 0;
  private historyBound = false;
  /** How many timeline items show right now. */
  private shown = TIMELINE_STEP;
  private readonly section: ReturnType<typeof section>;
  private readonly list: KeyedList<Activity>;
  private readonly moreButton: HTMLButtonElement;
  private readonly lessButton: HTMLButtonElement;

  constructor(private readonly ctx: UiContext) {
    const orderedList = h('ol', { class: 'ui-timeline' });
    this.moreButton = h('button', {
      class: 'ui-btn ui-btn--sm',
      type: 'button',
      on: { click: () => this.show(this.shown + TIMELINE_STEP) },
    });
    this.lessButton = h('button', {
      class: 'ui-btn ui-btn--sm',
      type: 'button',
      text: tr('Mostrar menos'),
      on: { click: () => this.show(TIMELINE_STEP) },
    });
    this.section = section(tr('Linha do tempo'), orderedList, h('div', { class: 'ui-timeline__more' }, this.moreButton, this.lessButton));
    this.el = this.section.el;
    this.list = new KeyedList<Activity>(orderedList, {
      key: (activity) => activity.id,
      create: createTimelineItem,
      update: (item, activity) => updateTimelineItem(item, activity, ctx.now()),
    });
  }

  /** Starts over for another agent and fetches its long history. */
  open(id: string): void {
    this.id = id;
    this.history = [];
    this.shown = TIMELINE_STEP;
    this.list.clear();
    this.loadHistory();
  }

  /** Redraws the timeline (newest first); in a replay, nothing after the replayed instant. */
  render(agent: AgentInfo): void {
    const until = this.historyUntil();
    this.history = mergeHistory(this.history, agent.recent, HISTORY_LIMIT, until);
    const items = this.history.slice(-this.shown).reverse();
    const hiddenCount = Math.max(0, this.history.length - this.shown);
    setHidden(this.moreButton, hiddenCount === 0);
    setText(this.moreButton, tr('Mostrar mais {0}', [Math.min(TIMELINE_STEP, hiddenCount)]));
    setHidden(this.lessButton, this.shown <= TIMELINE_STEP || this.history.length <= TIMELINE_STEP);
    this.list.sync(items);
    setText(this.section.extra, this.history.length ? String(this.history.length) : '');
  }

  private show(count: number): void {
    this.shown = Math.max(TIMELINE_STEP, count);
    this.ctx.invalidate();
  }

  /** The agent's long history (the latest request wins; see historyGeneration). */
  private loadHistory(): void {
    const id = this.id;
    if (!id) return;
    const request = ++this.historyRequest;
    const generation = this.historyGeneration;
    this.ctx.store
      .agentHistory(id)
      .then((loaded) => {
        // Another agent (request) or a source switch/rewind on the way (generation): the answer no longer counts.
        if (request !== this.historyRequest || generation !== this.historyGeneration) return;
        this.history = mergeHistory(
          loaded,
          this.history,
          HISTORY_LIMIT,
          this.ctx.store.replaying ? this.ctx.store.snapshot?.serverTime : undefined,
        );
        this.ctx.invalidate();
      })
      .catch(() => {
        // No long history: the timeline uses the snapshot's recent activities.
      });
  }

  /**
   * In a replay the timeline stops at the replayed instant. Switching the source or rewinding invalidates the request in
   * flight; on a switch it starts over from the snapshot (and, back to live, fetches the history again).
   */
  private historyUntil(): number | undefined {
    const replaying = this.ctx.store.replaying;
    const instant = this.ctx.store.snapshot?.serverTime ?? 0;
    if (this.historyBound) this.invalidateOnSourceChange(replaying, instant);
    this.historyBound = true;
    this.historyReplay = replaying;
    this.historyAt = instant;
    return replaying ? instant : undefined;
  }

  private invalidateOnSourceChange(replaying: boolean, instant: number): void {
    const sourceChanged = replaying !== this.historyReplay;
    const rewound = replaying && instant < this.historyAt;
    if (!sourceChanged && !rewound) return;
    this.historyGeneration++;
    if (!sourceChanged) return;
    this.history = [];
    if (!replaying) this.loadHistory();
  }
}
