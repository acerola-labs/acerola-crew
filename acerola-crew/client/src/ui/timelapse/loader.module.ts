// Data loading of the timelapse player (ui/timelapse.component.ts): the list of recorded days and the replay of the
// chosen day, with the status and message the bar shows while loading, when nothing was recorded and on errors.
import { dayKey } from '../../../../shared/timeline/timeline.module';
import {
  fetchTimelineDay,
  fetchTimelineDays,
  TimelineReplay,
  type TimelineDayInfo,
  type TimelineDays,
} from '../../net/timeline/timeline.module';
import { tr } from '../../../../shared/i18n.module';

/** Where the loading is. */
export type LoadStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

/** What the loader needs from the player. */
export interface LoaderHost {
  /** The bar is open (a closed bar drops late answers). */
  isOpen(): boolean;
  isPlaying(): boolean;
  /** Stops the playback before another day loads. */
  pause(): void;
  /** Asks for a new render. */
  invalidate(): void;
  /** A day is ready: the player shows it and, with `autoplay`, starts playing. */
  showReplay(replay: TimelineReplay, autoplay: boolean): void;
}

/** Loads the recorded days and their replays. */
export class TimelapseLoader {
  status: LoadStatus = 'idle';
  message = '';
  days: TimelineDayInfo[] = [];
  /** Days already loaded in this opening (today is fetched again at every opening: it is still growing). */
  private readonly cache = new Map<string, TimelineReplay>();
  /** Latest day load (quick day switches: only the last one counts). */
  private loadSeq = 0;
  private abort: AbortController | null = null;

  constructor(private readonly host: LoaderHost) {}

  /** Fetches the recorded days and loads the most recent one (today, if any). */
  async start(): Promise<void> {
    this.cache.clear();
    this.status = 'loading';
    this.message = tr('Carregando os dias gravados…');
    this.host.invalidate();
    this.abort?.abort();
    const abort = (this.abort = new AbortController());
    try {
      const reply = await fetchTimelineDays(abort.signal);
      if (!this.host.isOpen() || abort.signal.aborted) return;
      await this.openDays(reply);
    } catch (error) {
      if (abort.signal.aborted) return;
      this.fail(tr('Não foi possível buscar a linha do tempo no servidor.'), error);
    }
  }

  /** Cancels what is loading and goes back to idle (the bar closed). */
  stop(): void {
    this.abort?.abort();
    this.abort = null;
    this.status = 'idle';
  }

  /** The list of recorded days arrived: shows why there is nothing, or loads today (or the latest day). */
  private async openDays(reply: TimelineDays): Promise<void> {
    this.days = reply.days;
    if (!reply.days.length) {
      this.status = 'empty';
      this.message = reply.recording
        ? tr('Nada gravado ainda: o Crew grava o escritório enquanto está ligado. Volte daqui a pouco.')
        : tr('A gravação está desligada neste servidor (CREW_TIMELINE=0) e não há dias gravados.');
      this.host.invalidate();
      return;
    }
    const today = dayKey(Date.now());
    await this.loadDay(reply.days.find((entry) => entry.day === today)?.day ?? reply.days[0].day, true);
  }

  /** Shows an error message in the bar and logs the cause. */
  private fail(message: string, error: unknown): void {
    this.status = 'error';
    this.message = message;
    console.warn('[timelapse]', error);
    this.host.invalidate();
  }

  /** Fetches (or takes from the cache) the replay of a day; undefined when the load was superseded, aborted or failed. */
  private async fetchReplay(day: string, seq: number): Promise<TimelineReplay | undefined> {
    const cached = this.cache.get(day);
    if (cached) return cached;
    this.status = 'loading';
    this.message = tr('Carregando o dia…');
    this.host.invalidate();
    const abort = this.abort ?? new AbortController();
    let replay: TimelineReplay;
    try {
      replay = new TimelineReplay(day, await fetchTimelineDay(day, abort.signal));
    } catch (error) {
      if (abort.signal.aborted || !this.host.isOpen() || seq !== this.loadSeq) return undefined;
      this.fail(tr('Não foi possível carregar este dia.'), error);
      return undefined;
    }
    if (!this.host.isOpen()) return undefined;
    this.cache.set(day, replay);
    return seq === this.loadSeq ? replay : undefined;
  }

  /** Loads a day and hands it to the player (an empty day only sets the message). */
  async loadDay(day: string, autoplay = false): Promise<void> {
    const wasPlaying = this.host.isPlaying() || autoplay;
    const seq = ++this.loadSeq;
    this.host.pause();
    const replay = await this.fetchReplay(day, seq);
    if (!replay) return;
    if (replay.empty) {
      this.status = 'empty';
      this.message = tr('Nada gravado neste dia.');
      this.host.invalidate();
      return;
    }
    this.status = 'ready';
    this.message = '';
    this.host.showReplay(replay, wasPlaying);
    this.host.invalidate();
  }
}
