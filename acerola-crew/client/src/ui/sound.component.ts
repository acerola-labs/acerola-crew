// UI sounds (opt-in): wires the sound board to the preferences, plays the ambient sounds the world suggests (keyboard,
// elevator, social rounds) and unlocks the audio on the user's first gesture.
import { SoundBoard } from '../audio/board.component';
import type { SoundKind } from '../audio/scheduler.module';
import type { UiComponent, UiContext } from './context.type';

/** Minimum time between two previews: faster repeats are dropped (a slider drag would stutter otherwise). */
const PREVIEW_GAP_MS = 250;

/** Keeps the sound board in line with the preferences and plays the previews of the settings panel. */
export class SoundControl implements UiComponent {
  readonly board = new SoundBoard();
  private previewAt = 0;

  constructor(private ctx: UiContext) {
    this.sync();
    ctx.world.onSound?.((cue) => this.board.play(cue.kind, cue));
    // The browser only releases the audio after a user gesture.
    const unlock = () => {
      if (this.ctx.prefs.sound) void this.board.unlock();
    };
    addEventListener('pointerdown', unlock, { passive: true });
    addEventListener('keydown', unlock);
  }

  render(): void {
    this.sync();
  }

  /** Applies the current preferences (master switch, volume, categories). */
  sync(): void {
    this.board.configure(this.ctx.prefs.sound, this.ctx.prefs.sounds);
  }

  /** Plays a sample when a setting is touched (called from a click: it unlocks the audio). */
  preview(kind: SoundKind = 'pop'): void {
    this.sync();
    const now = performance.now();
    const ready = this.board.unlock();
    if (now - this.previewAt < PREVIEW_GAP_MS) return;
    this.previewAt = now;
    // The first "resume" of the AudioContext is asynchronous.
    void ready.then(() => this.board.play(kind));
  }
}
