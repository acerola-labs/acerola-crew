import { describe, expect, it } from 'vitest';
import { MAX_STYLES, MemoryStyleStorage, parseStyleInput, StyleLimitError, StyleStore } from './styles.module';

const ok = { name: ' Ana   Paula ', look: 'f', seed: 4_000_000_000, parts: { hairStyle: 'bob' } };

describe('parseStyleInput', () => {
  it('cleans the name and keeps the look, seed and parts', () => {
    expect(parseStyleInput(ok)).toEqual({ name: 'Ana Paula', look: 'f', seed: 4_000_000_000, parts: { hairStyle: 'bob' } });
    expect(parseStyleInput({ ...ok, parts: undefined }).parts).toEqual({});
  });

  it('rejects what the editor would never send', () => {
    for (const bad of [
      null,
      'x',
      { ...ok, name: '   ' },
      { ...ok, name: 'x'.repeat(25) },
      { ...ok, look: 'x' },
      { ...ok, seed: -1 },
      { ...ok, seed: 2 ** 32 },
      { ...ok, seed: 1.5 },
      { ...ok, parts: { skin: 'red' } },
    ]) {
      expect(() => parseStyleInput(bad), JSON.stringify(bad)).toThrow(RangeError);
    }
  });
});

describe('StyleStore', () => {
  it('saves, lists in order, deletes, and a restart brings the same styles back', async () => {
    const storage = new MemoryStyleStorage();
    const a = new StyleStore(storage);
    const one = a.add(ok);
    const two = a.add({ ...ok, name: 'Bia', look: 'm', seed: 7 });
    expect(a.list().map((s) => s.name)).toEqual(['Ana Paula', 'Bia']);
    expect(a.remove(one.id)).toBe(true);
    expect(a.remove(one.id)).toBe(false);
    await a.flush();

    const b = new StyleStore(storage);
    await b.load();
    expect(b.list()).toEqual([two]);
  });

  it('hands out copies, so a caller cannot change what is saved', () => {
    const a = new StyleStore();
    const s = a.add(ok);
    s.parts.hairStyle = 'long';
    a.list()[0].parts.hairStyle = 'long';
    expect(a.list()[0].parts).toEqual({ hairStyle: 'bob' });
  });

  it(`stops at ${MAX_STYLES} styles`, () => {
    const a = new StyleStore();
    for (let i = 0; i < MAX_STYLES; i++) a.add({ ...ok, name: `S${i}` });
    expect(() => a.add(ok)).toThrow(StyleLimitError);
  });
});
