// Sound board: one AudioContext for everything (created only after a user gesture, as the autoplay policy requires), a master
// volume with a limiter, and the scheduler that decides what plays.
import { SoundScheduler, type SoundKind, type SoundSettings } from './scheduler.module';
import { makeNoise, playVoice } from './synth.util';

/** Seconds between "now" and the scheduled start of a voice, so it never starts in the past. */
const START_LEAD_SECONDS = 0.01;

/** Soft limiter settings: several sounds at once never clip. */
const LIMITER = { threshold: -18, knee: 12, ratio: 6 } as const;

/** What a caller may tune about one sound. */
export interface PlayOptions {
  gain?: number;
  pan?: number;
  count?: number;
}

/** The audio graph once unlocked: the context, the limiter every voice goes through and the shared noise buffer. */
interface AudioGraph {
  context: AudioContext;
  limiter: AudioNode;
  noise: AudioBuffer | null;
}

/** The browser's AudioContext constructor (with the old WebKit prefix as fallback), if any. */
function audioContextConstructor(): typeof AudioContext | undefined {
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

/** Builds the context, the limiter in front of the speakers and the noise buffer. */
function createGraph(Constructor: typeof AudioContext): AudioGraph {
  const context = new Constructor();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = LIMITER.threshold;
  limiter.knee.value = LIMITER.knee;
  limiter.ratio.value = LIMITER.ratio;
  limiter.connect(context.destination);
  return { context, limiter, noise: makeNoise(context) };
}

/** Plays the sounds the world and the UI ask for, obeying the user's preferences. */
export class SoundBoard {
  readonly scheduler = new SoundScheduler();
  private graph: AudioGraph | null = null;
  private enabled = false;

  /** Applies the master switch and the user's sound preferences. */
  configure(enabled: boolean, settings: SoundSettings): void {
    this.enabled = enabled;
    this.scheduler.configure(enabled, settings);
  }

  /**
   * Must be called from a user gesture (click/key) so the browser releases audio. Resolves when the audio is ready
   * (or could not be released).
   */
  unlock(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    try {
      if (!this.graph) {
        const Constructor = audioContextConstructor();
        if (!Constructor) return Promise.resolve();
        this.graph = createGraph(Constructor);
      }
      if (this.graph.context.state === 'suspended') return this.graph.context.resume().catch(() => undefined);
    } catch {
      this.graph = null;
    }
    return Promise.resolve();
  }

  /** Plays `kind` if the preferences and the limits allow. Returns whether it played. */
  play(kind: SoundKind, options: PlayOptions = {}): boolean {
    const graph = this.graph;
    if (!graph || graph.context.state !== 'running') return false;
    const hidden = typeof document !== 'undefined' && document.hidden;
    const gain = this.scheduler.decide(kind, performance.now(), { hidden, gain: options.gain });
    if (gain === null) return false;
    try {
      playVoice(
        { context: graph.context, destination: graph.limiter },
        {
          kind,
          time: graph.context.currentTime + START_LEAD_SECONDS,
          options: { gain, pan: options.pan, count: options.count, rng: Math.random, noise: graph.noise },
        },
      );
      return true;
    } catch {
      return false;
    }
  }
}
