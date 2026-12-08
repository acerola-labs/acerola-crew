// Timeline track of the timelapse player: the chart of agents present/working per minute, the peak markers, the range
// slider and the hour ruler. It draws on demand and remembers what it last drew so it can skip identical frames.
import { BUCKET_MS, type TimelineBucket, type TimelineReplay } from '../net/timeline.module';
import { h, setAttr, setStyleVar } from './dom.component';
import { TIMELAPSE_ICONS } from './timelapse-icons.data';
import { clockLabel, hourTicks } from './timelapse-model.util';
import { tr } from '../../../shared/i18n.module';

/** Seconds the keyboard moves the slider with the arrows: 1 min. */
const STEP_SECONDS = 60;
/** Pixels kept free above the tallest bar. */
const CHART_PADDING = 3;
/** Height of the "someone is waiting" mark. */
const WAITING_MARK = 2;
const WORKING_ALPHA = 0.8;
const MAX_PIXEL_RATIO = 2;

/** What the track tells its owner. */
export interface TrackEvents {
  /** The slider moved to `seconds` after the start of the day; `final` when the user let go. */
  onScrub(seconds: number, final: boolean): void;
  /** Space on the slider: play or pause. */
  onToggle(): void;
  /** A peak marker was clicked. */
  onPeak(instant: number): void;
}

/** What the track draws. */
export interface TrackView {
  replay: TimelineReplay | null;
  includeDemo: boolean;
}

/** Colors the chart reads from the theme. */
interface ChartColors {
  working: string;
  waiting: string;
}

/** Drawing area: its size and how time maps to x. */
interface ChartLayout {
  width: number;
  height: number;
  max: number;
  barWidth: number;
  x(instant: number): number;
}

/** Position of an instant along the day, as a CSS percentage. */
const percentOf = (instant: number, from: number, span: number): string => `${((instant - from) / span) * 100}%`;

/** Draws one minute of the chart: agents present (gray), working (green) and the waiting mark. */
function paintBucket(context: CanvasRenderingContext2D, bucket: TimelineBucket, layout: ChartLayout, colors: ChartColors): void {
  const left = layout.x(bucket.at);
  const usable = layout.height - CHART_PADDING;
  const present = Math.round((bucket.present / layout.max) * usable);
  const working = Math.round((bucket.working / layout.max) * usable);
  if (present) {
    context.fillStyle = 'rgba(160, 176, 210, 0.28)'; // design-allow: canvas 2D: fillStyle only accepts a literal color
    context.fillRect(left, layout.height - present, layout.barWidth, present);
  }
  if (working) {
    context.globalAlpha = WORKING_ALPHA;
    context.fillStyle = colors.working;
    context.fillRect(left, layout.height - working, layout.barWidth, working);
    context.globalAlpha = 1;
  }
  if (bucket.waiting) {
    context.fillStyle = colors.waiting;
    context.fillRect(left, layout.height - Math.max(present, working) - WAITING_MARK, layout.barWidth, WAITING_MARK);
  }
}

/** The slider, chart, peak markers and ruler of the timeline. */
export class TimelapseTrack {
  /** The track element: chart, peak markers and slider. */
  readonly el: HTMLElement;
  /** The hour ruler, placed under the track. */
  readonly ticksEl: HTMLElement;
  readonly range: HTMLInputElement;
  private readonly chart: HTMLCanvasElement;
  private readonly peaksEl: HTMLElement;
  private signature = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly events: TrackEvents,
  ) {
    this.chart = h('canvas', { class: 'ui-lapse__chart', attrs: { 'aria-hidden': 'true' } });
    this.range = h('input', {
      class: 'ui-lapse__range',
      type: 'range',
      attrs: { min: 0, max: 0, step: STEP_SECONDS, value: 0, 'aria-label': tr('Momento da reprodução') },
    });
    this.range.addEventListener('input', () => events.onScrub(Number(this.range.value), false));
    this.range.addEventListener('change', () => events.onScrub(Number(this.range.value), true));
    this.range.addEventListener('keydown', (event) => {
      if (event.key === ' ') {
        event.preventDefault();
        events.onToggle();
      }
    });
    this.peaksEl = h('div', { class: 'ui-lapse__peaks' });
    this.ticksEl = h('div', { class: 'ui-lapse__ticks', attrs: { 'aria-hidden': 'true' } });
    this.el = h('div', { class: 'ui-lapse__track' }, this.chart, this.peaksEl, this.range);
  }

  /** Forces the next draw even if nothing seems to have changed (a new day was loaded). */
  invalidate(): void {
    this.signature = '';
  }

  /** Moves the slider thumb and the progress variable (`percent` is 0-100) and sets the spoken value of the slider. */
  setProgress(seconds: number, percent: number, valueText: string): void {
    const value = String(seconds);
    if (this.range.value !== value && document.activeElement !== this.range) this.range.value = value;
    setStyleVar(this.el, '--p', `${percent.toFixed(2)}%`);
    setAttr(this.range, 'aria-valuetext', valueText);
  }

  /** Draws the chart, the peak markers and the ruler; skips it when nothing changed (unless `force`). */
  draw(view: TrackView, force: boolean): void {
    const { replay } = view;
    const width = this.chart.clientWidth;
    const height = this.chart.clientHeight;
    const signature = `${replay?.day}|${replay?.records.length}|${view.includeDemo}|${width}x${height}`;
    if (!force && signature === this.signature) return;
    this.signature = signature;
    const context = this.chart.getContext('2d');
    if (!context || !width || !height) return;
    const ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
    this.chart.width = Math.round(width * ratio);
    this.chart.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    this.peaksEl.replaceChildren();
    this.ticksEl.replaceChildren();
    if (replay) this.drawReplay(context, replay, { width, height }, view.includeDemo);
  }

  private drawReplay(
    context: CanvasRenderingContext2D,
    replay: TimelineReplay,
    size: { width: number; height: number },
    includeDemo: boolean,
  ): void {
    const view = { includeDemo };
    const span = Math.max(1, replay.to - replay.from);
    const buckets = replay.buckets(view);
    const layout: ChartLayout = {
      ...size,
      max: Math.max(1, ...buckets.map((bucket) => bucket.present)),
      barWidth: Math.max(1, (BUCKET_MS / span) * size.width + 0.5),
      x: (instant) => ((instant - replay.from) / span) * size.width,
    };
    const css = getComputedStyle(this.root);
    const colors: ChartColors = {
      working: css.getPropertyValue('--st-working').trim() || '#4fd18b', // design-allow: canvas 2D: fillStyle only accepts a literal color
      waiting: css.getPropertyValue('--st-waiting').trim() || '#ffb547', // design-allow: canvas 2D: fillStyle only accepts a literal color
    };
    for (const bucket of buckets) paintBucket(context, bucket, layout, colors);
    for (const peak of replay.peaks(view)) this.peaksEl.append(this.peakButton(peak, replay.from, span));
    for (const tick of hourTicks(replay.from, replay.to)) {
      this.ticksEl.append(
        h('span', { class: 'ui-lapse__tick', text: clockLabel(tick), style: `left: ${percentOf(tick, replay.from, span)}` }),
      );
    }
  }

  private peakButton(peak: { at: number; working: number }, from: number, span: number): HTMLButtonElement {
    const label = tr('Pico às {0}: {1} {2}', [
      clockLabel(peak.at),
      peak.working,
      peak.working === 1 ? tr('agente trabalhando') : tr('agentes trabalhando'),
    ]);
    const button = h('button', {
      class: 'ui-lapse__peak',
      type: 'button',
      title: label,
      attrs: { 'aria-label': label },
      style: `left: ${percentOf(peak.at, from, span)}`,
    });
    button.innerHTML = TIMELAPSE_ICONS.peak;
    button.addEventListener('click', () => this.events.onPeak(peak.at));
    return button;
  }
}
