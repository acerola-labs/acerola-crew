// Playback bar of the timelapse: the DOM of the controls (play, clock, day, speed, demo, back to live), the timeline
// track, the "REPLAY" badge and the sepia vignette. It only draws what the player tells it and reports the user's actions.
import { dayKey } from '../../../shared/timeline/timeline.module';
import type { TimelineDayInfo, TimelineReplay } from '../net/timeline.module';
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom.component';
import { TIMELAPSE_ICONS } from './timelapse-icons.data';
import { clockLabel, dayLabel, SPEEDS, speedHint, type Speed } from './timelapse-model.util';
import { TimelapseTrack } from './timelapse-track.component';
import { tr } from '../../../shared/i18n.module';

/** What the user can do on the bar; the player implements it. */
export interface BarActions {
  togglePlay(): void;
  /** Picks a speed; `focus` moves the keyboard focus to its button (arrow keys). */
  setSpeed(speed: Speed, focus: boolean): void;
  toggleDemo(): void;
  close(): void;
  /** The slider moved to `seconds` after the start of the day. */
  scrub(seconds: number, final: boolean): void;
  seek(instant: number): void;
  loadDay(day: string): void;
}

/** Where the player is, as far as the bar is concerned. */
export interface BarView {
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error';
  message: string;
  days: readonly TimelineDayInfo[];
  replay: TimelineReplay | null;
  playing: boolean;
  speed: Speed;
  includeDemo: boolean;
  /** The replayed instant. */
  time: number;
}

/** Arrow keys on the speed group move the selection (radiogroup pattern): +1 forwards, -1 backwards. */
const SPEED_ARROWS: ReadonlyMap<string, number> = new Map([
  ['ArrowRight', 1],
  ['ArrowDown', 1],
  ['ArrowLeft', -1],
  ['ArrowUp', -1],
]);

/** The label of the play button for the current state. */
function playLabel(view: BarView): string {
  if (view.playing) return tr('Pausar');
  return view.replay && view.time >= view.replay.to ? tr('Reproduzir de novo') : tr('Reproduzir');
}

/** The controls, track and badge of the timelapse. */
export class TimelapseBar {
  readonly el: HTMLElement;
  readonly badge: HTMLElement;
  readonly vignette: HTMLElement;
  readonly track: TimelapseTrack;
  private readonly playButton: HTMLButtonElement;
  private readonly timeEl: HTMLElement;
  private readonly spanEl: HTMLElement;
  private readonly daySelect: HTMLSelectElement;
  private readonly speedButtons = new Map<Speed, HTMLButtonElement>();
  private readonly demoButton: HTMLButtonElement;
  private readonly messageEl: HTMLElement;
  private readonly badgeTime: HTMLElement;
  private readonly badgeDay: HTMLElement;
  private readonly badgeNote: HTMLElement;
  private daysSignature = '';

  constructor(
    root: HTMLElement,
    private readonly actions: BarActions,
  ) {
    this.playButton = iconButton(TIMELAPSE_ICONS.play, tr('Reproduzir'), () => actions.togglePlay(), 'ui-lapse__play');
    this.timeEl = h('strong', { class: 'ui-lapse__time', text: '--:--' });
    this.spanEl = h('span', { class: 'ui-lapse__span' });
    this.daySelect = h('select', {
      class: 'ui-lapse__day',
      attrs: { 'aria-label': tr('Dia gravado') },
      on: { change: () => actions.loadDay(this.daySelect.value) },
    });
    this.demoButton = h('button', {
      class: 'ui-btn ui-btn--sm ui-lapse__demo',
      type: 'button',
      text: tr('Demonstração'),
      title: tr('Mostrar também os agentes do modo demonstração gravados neste dia'),
      hidden: true,
    });
    this.demoButton.addEventListener('click', () => actions.toggleDemo());
    this.track = new TimelapseTrack(root, {
      onScrub: (seconds, final) => actions.scrub(seconds, final),
      onToggle: () => actions.togglePlay(),
      onPeak: (instant) => actions.seek(instant),
    });
    this.messageEl = h('p', { class: 'ui-lapse__msg', role: 'status', hidden: true });
    this.el = this.buildPanel();
    this.badgeTime = h('strong', { class: 'ui-lapse-badge__time' });
    this.badgeDay = h('span', { class: 'ui-lapse-badge__day' });
    this.badgeNote = h('span', { class: 'ui-lapse-badge__note' });
    this.badge = this.buildBadge();
    this.vignette = h('div', { class: 'ui-lapse-vignette', hidden: true, attrs: { 'aria-hidden': 'true' } });
  }

  private buildPanel(): HTMLElement {
    const live = h(
      'button',
      { class: 'ui-btn ui-btn--sm ui-lapse__live', type: 'button', title: tr('Sair do timelapse e voltar ao escritório ao vivo (L)') },
      h('span', { class: 'ui-lapse__live-dot', attrs: { 'aria-hidden': 'true' } }),
      tr('Voltar ao vivo'),
    );
    live.addEventListener('click', () => this.actions.close());
    const row = h(
      'div',
      { class: 'ui-lapse__row' },
      this.playButton,
      h('div', { class: 'ui-lapse__clock' }, this.timeEl, this.spanEl),
      this.daySelect,
      h('span', { class: 'ui-lapse__grow' }),
      this.buildSpeedGroup(),
      this.demoButton,
      live,
    );
    const panel = h(
      'section',
      { class: 'ui-panel ui-lapse', hidden: true, attrs: { 'aria-label': tr('Timelapse do dia') } },
      row,
      this.messageEl,
      h('div', { class: 'ui-lapse__timeline' }, this.track.el, this.track.ticksEl),
    );
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        this.actions.close();
      }
    });
    return panel;
  }

  private buildBadge(): HTMLElement {
    return h(
      'div',
      { class: 'ui-lapse-badge', hidden: true, role: 'status', attrs: { 'aria-live': 'off' } },
      h('span', { class: 'ui-lapse-badge__rec', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-lapse-badge__label', text: 'REPLAY' }),
      this.badgeTime,
      this.badgeDay,
      this.badgeNote,
    );
  }

  private buildSpeedGroup(): HTMLElement {
    const group = h('div', { class: 'ui-seg ui-lapse__speed', role: 'radiogroup', attrs: { 'aria-label': tr('Velocidade') } });
    for (const speed of SPEEDS) {
      const button = h('button', {
        class: 'ui-seg__opt',
        type: 'button',
        role: 'radio',
        text: `${speed}×`,
        title: speedHint(speed),
        attrs: { 'aria-checked': 'false' },
      });
      button.addEventListener('click', () => this.actions.setSpeed(speed, false));
      button.addEventListener('keydown', (event) => {
        const direction = SPEED_ARROWS.get(event.key);
        if (!direction) return;
        event.preventDefault();
        event.stopPropagation();
        this.actions.setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + direction + SPEEDS.length) % SPEEDS.length], true);
      });
      this.speedButtons.set(speed, button);
      group.append(button);
    }
    return group;
  }

  /** Marks the current speed and leaves only it in the Tab order; with `focus`, moves the keyboard focus to that speed. */
  syncSpeed(current: Speed, focus?: Speed): void {
    for (const [speed, button] of this.speedButtons) {
      const selected = speed === current;
      setAttr(button, 'aria-checked', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    if (focus !== undefined) this.speedButtons.get(focus)?.focus();
  }

  /** The controls: enabled state, labels, speed, demo toggle, day list, slider limit and span. Not called while closed. */
  update(view: BarView): void {
    const { replay } = view;
    const ready = view.status === 'ready' && !!replay;
    setHidden(this.messageEl, ready || !view.message);
    setText(this.messageEl, view.message);
    this.el.classList.toggle('is-loading', view.status === 'loading');
    this.playButton.disabled = !ready;
    this.track.range.disabled = !ready;
    this.daySelect.disabled = !view.days.length;
    this.playButton.innerHTML = view.playing ? TIMELAPSE_ICONS.pause : TIMELAPSE_ICONS.play;
    const label = playLabel(view);
    setAttr(this.playButton, 'aria-label', label);
    setTitle(this.playButton, tr('{0} (espaço na linha do tempo)', [label]));
    this.syncSpeed(view.speed);
    setHidden(this.demoButton, !(replay?.hasDemo && replay.hasReal));
    this.demoButton.classList.toggle('is-on', view.includeDemo);
    setAttr(this.demoButton, 'aria-pressed', String(view.includeDemo));
    this.updateDays(view);
    if (replay) {
      setAttr(this.track.range, 'max', String(Math.max(0, Math.round((replay.to - replay.from) / 1000))));
      setText(this.spanEl, `${clockLabel(replay.from)}–${clockLabel(replay.to)}`);
    }
  }

  private updateDays(view: BarView): void {
    const today = dayKey(Date.now());
    const signature = `${today}|${view.days.map((day) => `${day.day}:${day.from}:${day.to}`).join(',')}`;
    if (signature !== this.daysSignature) {
      this.daysSignature = signature;
      this.daySelect.replaceChildren(
        ...view.days.map((day) =>
          h('option', { text: `${dayLabel(day.day, today)} · ${clockLabel(day.from)}–${clockLabel(day.to)}`, attrs: { value: day.day } }),
        ),
      );
    }
    if (view.replay && this.daySelect.value !== view.replay.day) this.daySelect.value = view.replay.day;
  }

  /** Current time (bar and badge) and the position on the timeline: cheap, runs on every playback frame. */
  renderClock(replay: TimelineReplay | null, time: number): void {
    if (!replay) {
      setText(this.timeEl, '--:--');
      return;
    }
    const text = clockLabel(time);
    setText(this.timeEl, text);
    setText(this.badgeTime, text);
    const today = dayKey(Date.now());
    const dayText = replay.day === today ? '' : dayLabel(replay.day, today);
    setText(this.badgeDay, dayText);
    replay.moveTo(time);
    setText(
      this.badgeNote,
      replay.isOff(time) ? (replay.limited ? tr('gravação pausada (limite do dia)') : tr('sem dados (servidor desligado)')) : '',
    );
    const percent = replay.to > replay.from ? ((time - replay.from) / (replay.to - replay.from)) * 100 : 0;
    this.track.setProgress(Math.round((time - replay.from) / 1000), percent, `${text}${replay.day === today ? '' : `, ${dayText}`}`);
  }
}
