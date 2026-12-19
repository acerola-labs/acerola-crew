// The tonal sound recipes: every sound has notes, and they are well-formed.
import { describe, expect, it } from 'vitest';
import { CATEGORY_OF, type SoundKind } from './scheduler.module';
import { TONE_RECIPES, type TonalSoundKind } from './synth-recipes.data';

describe('tonal recipes', () => {
  it('every tonal sound is a known sound kind and has at least one note', () => {
    for (const kind of Object.keys(TONE_RECIPES) as TonalSoundKind[]) {
      expect(CATEGORY_OF[kind as SoundKind]).toBeDefined();
      expect(TONE_RECIPES[kind].length).toBeGreaterThan(0);
    }
  });

  it('notes have positive pitch, loudness and timing', () => {
    for (const notes of Object.values(TONE_RECIPES)) {
      for (const note of notes) {
        expect(note.freq).toBeGreaterThan(0);
        expect(note.peak).toBeGreaterThan(0);
        expect(note.attack).toBeGreaterThan(0);
        expect(note.decay).toBeGreaterThan(0);
        expect(note.delay).toBeGreaterThanOrEqual(0);
        if (note.glideTo !== undefined) expect(note.glideTo).toBeGreaterThan(0);
      }
    }
  });
});
