// Sounds synthesized with WebAudio (no audio files): short, quiet and soft in timbre.
import type { SoundKind } from './scheduler.module';
import { TONE_RECIPES, type TonalSoundKind, type ToneRecipe } from './synth-recipes.data';

/** What a voice needs besides its kind and start time. */
export interface VoiceOpts {
  /** Final gain (already with the master volume). */
  gain: number;
  /** -1 .. 1 (left .. right). */
  pan?: number;
  /** Keyboard: keys in the burst. */
  count?: number;
  rng: () => number;
  /** Short white noise (keys). */
  noise: AudioBuffer | null;
}

/** The audio graph a voice plays into. */
export interface VoiceOutput {
  context: AudioContext;
  destination: AudioNode;
}

/** One sound to play: which, when (AudioContext time) and with what options. */
export interface VoiceRequest {
  kind: SoundKind;
  time: number;
  options: VoiceOpts;
}

/** Where a voice plays, once panning is applied: the context, the node to connect to and the request. */
interface VoiceScope {
  context: AudioContext;
  out: AudioNode;
  time: number;
  options: VoiceOpts;
}

/** Silence floor of the exponential envelopes (they cannot reach 0). */
const SILENCE = 0.0001;
const MIN_PEAK = 0.0002;
/** Longest pitch glide of a swept note (s). */
const MAX_GLIDE_SECONDS = 0.08;
/** Time the oscillator is kept alive after its envelope ends (s). */
const OSCILLATOR_TAIL_SECONDS = 0.05;

const WHITE_NOISE_SECONDS = 0.06;

const ARCADE_FILTER_HZ = 2600;
const ARCADE_NOTES_HZ = [1046.5, 1318.5, 1568, 1760, 2093];
const ARCADE_NOTE_COUNT = 3;
const ARCADE_NOTE_SPACING = 0.055;
const ARCADE_PEAK = 0.03;

const KEYS_MAX_BURST = 8;
const KEYS_DEFAULT_BURST = 4;
const KEYS_PEAK = 0.08;
const KEYS_GAP_SECONDS = 0.06;
/** Chance that a key press is followed by a longer pause, like a typist thinking. */
const KEYS_PAUSE_CHANCE = 0.15;
const KEYS_PAUSE_SECONDS = 0.12;

/** Percussive envelope: short attack and exponential decay. */
function applyEnvelope(gain: GainNode, time: number, shape: { peak: number; attack: number; decay: number }): void {
  gain.gain.setValueAtTime(SILENCE, time);
  gain.gain.exponentialRampToValueAtTime(Math.max(MIN_PEAK, shape.peak), time + shape.attack);
  gain.gain.exponentialRampToValueAtTime(SILENCE, time + shape.attack + shape.decay);
}

/** Plays one oscillator note (with its envelope and optional glide) starting at `time`. */
function playTone(scope: VoiceScope, recipe: ToneRecipe, destination: AudioNode = scope.out): void {
  const start = scope.time + recipe.delay;
  const oscillator = scope.context.createOscillator();
  const gain = scope.context.createGain();
  oscillator.type = recipe.type;
  oscillator.frequency.setValueAtTime(recipe.freq, start);
  if (recipe.glideTo) oscillator.frequency.exponentialRampToValueAtTime(recipe.glideTo, start + Math.min(recipe.decay, MAX_GLIDE_SECONDS));
  applyEnvelope(gain, start, recipe);
  oscillator.connect(gain).connect(destination);
  oscillator.start(start);
  oscillator.stop(start + recipe.attack + recipe.decay + OSCILLATOR_TAIL_SECONDS);
}

/** Creates a buffer of white noise (the base of the keys). */
export function makeNoise(context: AudioContext): AudioBuffer | null {
  try {
    const length = Math.floor(context.sampleRate * WHITE_NOISE_SECONDS);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
    return buffer;
  } catch {
    return null;
  }
}

/** Plays the fixed notes of a tonal sound, scaled by the final gain. */
function playRecipe(kind: TonalSoundKind): (scope: VoiceScope) => void {
  return (scope) => {
    for (const note of TONE_RECIPES[kind]) playTone(scope, { ...note, peak: note.peak * scope.options.gain });
  };
}

/** Arcade: an arpeggio of three square-wave notes, filtered so it does not hurt. */
function playArcade(scope: VoiceScope): void {
  const lowpass = scope.context.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = ARCADE_FILTER_HZ;
  lowpass.connect(scope.out);
  for (let i = 0; i < ARCADE_NOTE_COUNT; i++) {
    const freq = ARCADE_NOTES_HZ[Math.floor(scope.options.rng() * ARCADE_NOTES_HZ.length)];
    const note: ToneRecipe = {
      type: 'square',
      freq,
      delay: i * ARCADE_NOTE_SPACING,
      peak: ARCADE_PEAK * scope.options.gain,
      attack: 0.003,
      decay: 0.05,
    };
    playTone(scope, note, lowpass);
  }
}

/** Keyboard burst: clicks of filtered noise with irregular gaps, like real typing. */
function playKeys(scope: VoiceScope): void {
  const { context, out, options } = scope;
  if (!options.noise) return;
  const presses = Math.max(1, Math.min(KEYS_MAX_BURST, options.count ?? KEYS_DEFAULT_BURST));
  let cursor = scope.time;
  for (let i = 0; i < presses; i++) {
    const source = context.createBufferSource();
    source.buffer = options.noise;
    const bandpass = context.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1900 + options.rng() * 1500;
    bandpass.Q.value = 1.4;
    const gain = context.createGain();
    applyEnvelope(gain, cursor, {
      peak: KEYS_PEAK * options.gain * (0.6 + options.rng() * 0.4),
      attack: 0.0015,
      decay: 0.022 + options.rng() * 0.012,
    });
    source.connect(bandpass).connect(gain).connect(out);
    source.start(cursor, options.rng() * 0.02, 0.04);
    cursor += KEYS_GAP_SECONDS + options.rng() * 0.08 + (options.rng() < KEYS_PAUSE_CHANCE ? KEYS_PAUSE_SECONDS : 0);
  }
}

/** How each sound kind is voiced (the compiler rejects a kind left out). */
const VOICES: Readonly<Record<SoundKind, (scope: VoiceScope) => void>> = {
  chime: playRecipe('chime'),
  pop: playRecipe('pop'),
  elevator: playRecipe('elevator'),
  keys: playKeys,
  pingpong: playRecipe('pingpong'),
  table: playRecipe('table'),
  arcade: playArcade,
};

/** Routes a voice through a stereo panner when it is panned (and the browser has one); otherwise straight to the destination. */
function panned(output: VoiceOutput, pan: number | undefined): AudioNode {
  if (!pan || typeof output.context.createStereoPanner !== 'function') return output.destination;
  const panner = output.context.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  panner.connect(output.destination);
  return panner;
}

/** Plays `request.kind` at `request.time` (AudioContext time) into the output's destination. */
export function playVoice(output: VoiceOutput, request: VoiceRequest): void {
  const out = panned(output, request.options.pan);
  VOICES[request.kind]({ context: output.context, out, time: request.time, options: request.options });
}
