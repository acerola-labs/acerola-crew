// Timelapse of the day (the "Timelapse" button of the top bar, or the L key): a playback bar with the day, play/pause,
// speed, a draggable timeline (with the chart of agents present/working and the peak marks) and "Back to live"; a
// "REPLAY 14:32" badge and a sepia tone on the office.
// During the replay the store receives the rebuilt snapshots (net/timeline.module.ts) in place of the SSE ones, which
// stays connected underneath, and the world runs on the playback clock, with the animations sped up
// (world/playback.util.ts). Jumping to another point (dragging, peaks, switching day) restarts the world: everybody
// already appears in place, without walking to the desk.
import type { TimelineReplay } from '../net/timeline.module';
import type { WorldPlayback } from '../world/api.module';
import { animScale } from '../world/playback.util';
import type { UiComponent, UiContext } from './context.type';
import { setHidden } from './dom.component';
import { TimelapseBar, type BarActions, type BarView } from './timelapse-bar.component';
import { TimelapseLoader } from './timelapse-loader.module';
import { DEFAULT_SPEED, type Speed } from './timelapse-model.util';
import { tr } from '../../../shared/i18n.module';

export { dayLabel, hourTicks, SPEEDS, type Speed } from './timelapse-model.util';

/** The store (and the interface) gets a rebuilt snapshot at most every 200 ms, like the server hub. */
const PUSH_MS = 200;
/** Dragging the timeline, the world restarts at most every 120 ms. */
const SEEK_MS = 120;
/** Longest real-time step a frame may advance the playback by. */
const MAX_FRAME_MS = 250;

/** Plays back a recorded day of the office. */
export class TimelapsePlayer implements UiComponent {
  readonly el: HTMLElement;
  readonly badge: HTMLElement;
  readonly vignette: HTMLElement;

  private open = false;
  /** Last value written to --lapse-h (-1 = none yet). */
  private lapseH = -1;
  private replay: TimelineReplay | null = null;
  /** Store and world in replay mode. */
  private active = false;
  private t = 0;
  private playing = false;
  private speed: Speed = DEFAULT_SPEED;
  private includeDemo = true;
  private raf = 0;
  private lastReal = 0;
  private lastPush = 0;
  private lastSeek = 0;
  private seekTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly playback: WorldPlayback = {
    clock: () => this.t,
    scale: () => (this.playing ? animScale(this.speed) : 0),
  };
  private readonly bar: TimelapseBar;
  private readonly loader = new TimelapseLoader({
    isOpen: () => this.open,
    isPlaying: () => this.playing,
    pause: () => this.pause(),
    invalidate: () => this.ctx.invalidate(),
    showReplay: (replay, autoplay) => this.showReplay(replay, autoplay),
  });

  constructor(private ctx: UiContext) {
    this.bar = new TimelapseBar(ctx.root, this.barActions());
    this.el = this.bar.el;
    this.badge = this.bar.badge;
    this.vignette = this.bar.vignette;
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => this.bar.track.draw(this.barView(), true)).observe(this.bar.track.el);
      new ResizeObserver(() => this.syncHeight()).observe(this.el);
    }
  }

  /** What the bar's controls do. */
  private barActions(): BarActions {
    return {
      togglePlay: () => this.togglePlay(),
      setSpeed: (speed, focus) => {
        this.speed = speed;
        if (focus) this.bar.syncSpeed(speed, speed);
        this.ctx.invalidate();
      },
      toggleDemo: () => {
        this.includeDemo = !this.includeDemo;
        if (this.active) this.seek(this.t);
        this.ctx.invalidate();
      },
      close: () => this.close(),
      scrub: (seconds, final) => this.scrub((this.replay?.from ?? 0) + seconds * 1000, final),
      seek: (instant) => {
        this.seek(instant);
        this.ctx.invalidate();
      },
      loadDay: (day) => void this.loader.loadDay(day),
    };
  }

  /**
   * Height of the bar so the toasts (.ui-toasts) stay above it during the replay; 0 with the bar closed. Called by the
   * ResizeObserver (opening and closing also change the size), not at every render: in the replay the render runs on
   * every frame, and measuring would force the page layout. The variable is only rewritten when it changes.
   */
  private syncHeight(): void {
    const height = this.open ? Math.round(this.el.getBoundingClientRect().height) : 0;
    if (height === this.lapseH) return;
    this.lapseH = height;
    this.ctx.root.style.setProperty('--lapse-h', `${height}px`);
  }

  /** The bar is open. */
  get isOpen(): boolean {
    return this.open;
  }

  /** The replayed instant (the same as the badge and the world), or null while live. */
  get replayTime(): number | null {
    return this.active ? this.t : null;
  }

  /** Opens or closes the bar. */
  toggle(): void {
    if (this.open) this.close();
    else void this.show();
  }

  /** Opens the bar, fetches the recorded days and starts playing the most recent one (today, if any). */
  async show(): Promise<void> {
    if (this.open) return;
    this.open = true;
    await this.loader.start();
  }

  /** Closes the bar and goes back to live. */
  close(): void {
    if (!this.open) return;
    this.open = false;
    this.loader.stop();
    this.exit();
    this.ctx.invalidate();
    this.ctx.announce(tr('De volta ao escritório ao vivo.'));
  }

  /** Redraws the bar, the badge and the vignette. */
  render(): void {
    setHidden(this.el, !this.open);
    const replaying = this.active;
    setHidden(this.badge, !replaying);
    setHidden(this.vignette, !replaying);
    this.ctx.root.classList.toggle('is-replay', replaying);
    document.documentElement.classList.toggle('is-replay', replaying);
    if (!this.open) return;
    this.bar.update(this.barView());
    this.bar.track.draw(this.barView(), false);
    this.renderClock();
  }

  private barView(): BarView {
    return {
      status: this.loader.status,
      message: this.loader.message,
      days: this.loader.days,
      replay: this.replay,
      playing: this.playing,
      speed: this.speed,
      includeDemo: this.includeDemo,
      time: this.t,
    };
  }

  private renderClock(): void {
    this.bar.renderClock(this.replay, this.t);
  }

  /** A day finished loading: shows it from its first instant and, with `autoplay`, starts playing. */
  private showReplay(replay: TimelineReplay, autoplay: boolean): void {
    this.replay = replay;
    // Only demo agents in the day (e.g. the GIF generator): shows them; with real agents, those come first.
    this.includeDemo = !replay.hasReal;
    this.bar.track.invalidate();
    this.seek(replay.from);
    if (autoplay) this.play();
  }

  // ---------------------------------------------------------------- playback

  private togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
    this.ctx.invalidate();
  }

  private play(): void {
    const replay = this.replay;
    if (!replay || this.playing) return;
    if (this.t >= replay.to) this.seek(replay.from);
    this.playing = true;
    this.lastReal = performance.now();
    this.lastPush = this.lastReal;
    this.raf ||= requestAnimationFrame(this.loop);
  }

  private pause(): void {
    this.playing = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    // Last exact point for the interface (the pause freezes the world on it).
    if (this.active) this.push();
  }

  /** Playback clock: with the tab hidden rAF stops and the playback waits along. */
  private loop = (): void => {
    this.raf = 0;
    const replay = this.replay;
    if (!this.playing || !replay) return;
    const real = performance.now();
    const elapsed = Math.min(MAX_FRAME_MS, Math.max(0, real - this.lastReal));
    this.lastReal = real;
    this.t = Math.min(replay.to, this.t + elapsed * this.speed);
    const ended = this.t >= replay.to;
    if (ended || real - this.lastPush >= PUSH_MS) {
      this.lastPush = real;
      this.push();
    }
    this.renderClock();
    if (ended) {
      this.playing = false;
      this.ctx.announce(tr('Fim da gravação deste dia.'));
      this.ctx.invalidate();
      return;
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  /** Snapshot of the current instant for the store (the first one turns replay mode on; the world applies it at once). */
  private push(): void {
    const replay = this.replay;
    if (!replay) return;
    replay.moveTo(this.t);
    this.ctx.store.pushReplay(replay.snapshot(this.t, { includeDemo: this.includeDemo }));
  }

  /** Jumps to `time`: restarts the world (everybody already in place) and publishes the state of that instant. */
  private seek(time: number): void {
    const replay = this.replay;
    if (!replay) return;
    this.t = Math.min(replay.to, Math.max(replay.from, time));
    this.active = true;
    this.ctx.world.setPlayback?.(this.playback);
    this.push();
    this.lastPush = performance.now();
    this.renderClock();
  }

  /** Dragging the timeline: follows the finger with the clock and restarts the world, throttled. */
  private scrub(time: number, final: boolean): void {
    if (!this.replay) return;
    this.t = time;
    this.renderClock();
    if (this.seekTimer) clearTimeout(this.seekTimer);
    this.seekTimer = null;
    const wait = SEEK_MS - (performance.now() - this.lastSeek);
    if (final || wait <= 0) {
      this.lastSeek = performance.now();
      this.seek(time);
      return;
    }
    this.seekTimer = setTimeout(() => {
      this.seekTimer = null;
      this.lastSeek = performance.now();
      this.seek(this.t);
    }, wait);
  }

  /** Leaves replay mode: the world restarts live and the store goes back to the SSE. */
  private exit(): void {
    this.pause();
    if (this.seekTimer) clearTimeout(this.seekTimer);
    this.seekTimer = null;
    if (!this.active) return;
    this.active = false;
    this.ctx.world.setPlayback?.(null);
    this.ctx.store.stopReplay();
    this.replay = null;
  }
}
