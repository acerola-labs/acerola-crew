// Recipes of the plain tonal sounds: each one is a list of oscillator notes that synth.util.ts plays at the same moment.

/** One oscillator note of a sound: its pitch, loudness (relative to the final gain) and shape in time. */
export interface ToneRecipe {
  type: OscillatorType;
  /** Starting frequency (Hz). */
  freq: number;
  /** Delay after the sound starts (s). */
  delay: number;
  /** Peak loudness, as a fraction of the final gain. */
  peak: number;
  /** Time to reach the peak (s). */
  attack: number;
  /** Time to fade out after the peak (s). */
  decay: number;
  /** Frequency the note glides to (Hz), when it is a sweep. */
  glideTo?: number;
}

/** The sounds made only of fixed notes (keys and arcade are generated at random instead). */
export type TonalSoundKind = 'chime' | 'pop' | 'elevator' | 'pingpong' | 'table';

/** The notes of each tonal sound. */
export const TONE_RECIPES: Readonly<Record<TonalSoundKind, readonly ToneRecipe[]>> = {
  // soft bell: two partials and a third note right after, with a long decay
  chime: [
    { type: 'sine', freq: 880, delay: 0, peak: 0.16, attack: 0.012, decay: 1.1 },
    { type: 'sine', freq: 1318.5, delay: 0, peak: 0.08, attack: 0.012, decay: 1.1 },
    { type: 'sine', freq: 1174.7, delay: 0.14, peak: 0.1, attack: 0.012, decay: 1.1 },
  ],
  // "pop": a short downward sweep
  pop: [{ type: 'triangle', freq: 740, delay: 0, peak: 0.14, attack: 0.008, decay: 0.15, glideTo: 330 }],
  // elevator "ding": one round note with the bell shimmer fading out sooner
  elevator: [
    { type: 'sine', freq: 784, delay: 0, peak: 0.11, attack: 0.004, decay: 1.5 },
    { type: 'sine', freq: 1568, delay: 0, peak: 0.025, attack: 0.004, decay: 0.7 },
    { type: 'sine', freq: 2164, delay: 0, peak: 0.012, attack: 0.004, decay: 0.25 },
  ],
  // paddle hit: a sharp "tok" with the pitch falling
  pingpong: [{ type: 'sine', freq: 1250, delay: 0, peak: 0.09, attack: 0.002, decay: 0.06, glideTo: 880 }],
  // table bounce: lower and shorter
  table: [{ type: 'sine', freq: 760, delay: 0, peak: 0.06, attack: 0.002, decay: 0.045, glideTo: 520 }],
};
