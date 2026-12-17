// Timelapse of the day. The player (ui/timelapse.component.ts, with the timeline and the replay) lives in a separate
// piece of the bundle and is only downloaded the first time it opens; until then, `replayTime` is null and the office
// keeps following the normal clock.
import type { UiComponent, UiContext } from '../context.type';
import type { TimelapsePlayer } from './timelapse.component';
import { tr } from '../../../../shared/i18n.module';

/** Opens the timelapse player on demand, downloading its code the first time. */
export class TimelapseLauncher implements UiComponent {
  private player: TimelapsePlayer | null = null;
  private loading: Promise<TimelapsePlayer> | null = null;

  /** `mount` puts the vignette, bar and badge of the player into the interface when it is created. */
  constructor(
    private readonly ctx: UiContext,
    private readonly mount: (player: TimelapsePlayer) => void,
  ) {}

  /** The player is open. */
  get isOpen(): boolean {
    return this.player?.isOpen ?? false;
  }

  /** The replayed instant, or null while live (or before the player was ever opened). */
  get replayTime(): number | null {
    return this.player?.replayTime ?? null;
  }

  /** Opens or closes the player (downloading it on first use). */
  toggle(): void {
    if (this.player) this.player.toggle();
    else
      void this.load()
        .then((player) => player.toggle())
        .catch(() => this.ctx.announce(tr('Não foi possível abrir o timelapse.')));
  }

  /** Closes the player, if it was ever opened. */
  close(): void {
    this.player?.close();
  }

  /** Redraws the player, if it was ever opened. */
  render(): void {
    this.player?.render();
  }

  private load(): Promise<TimelapsePlayer> {
    this.loading ??= import('./timelapse.component').then((module) => {
      const player = new module.TimelapsePlayer(this.ctx);
      this.mount(player);
      this.player = player;
      return player;
    });
    // It failed (the network dropped during the download): the next attempt downloads again.
    this.loading.catch(() => (this.loading = null));
    return this.loading;
  }
}
