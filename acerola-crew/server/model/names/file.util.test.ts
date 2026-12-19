import { describe, expect, it } from 'vitest';
import { parseNamesFile } from './file.util';

describe('parseNamesFile', () => {
  it('keeps valid names with their look and drops the ones that are off', () => {
    const snapshot = parseNamesFile(
      JSON.stringify({
        version: 1,
        names: {
          a: { name: 'Ana', look: 'f', at: 5, seed: 7, parts: { skin: '#AABBCC' } },
          b: { name: 'Bia', look: 'f' },
          c: { name: 'Caio', look: 'x' },
          d: null,
          e: { name: 'Edu', look: 'm', at: 'x', seed: -1, parts: { skin: '#aabbcc' } },
        },
      }),
    );
    expect([...snapshot.names.keys()]).toEqual(['a', 'b', 'e']);
    expect(snapshot.names.get('a')).toEqual({ name: 'Ana', look: 'f', at: 5, seed: 7, parts: { skin: '#aabbcc' } });
    expect(snapshot.names.get('b')).toEqual({ name: 'Bia', look: 'f', at: 0 });
    expect(snapshot.names.get('e')).toEqual({ name: 'Edu', look: 'm', at: 0 });
  });

  it('moves rooms to the normalized id and the last used spelling wins', () => {
    const snapshot = parseNamesFile(
      JSON.stringify({
        version: 1,
        names: {},
        rooms: {
          'c:/proj': { name: 'Old', look: 'f', seed: 1, at: 1 },
          'C:/proj': { name: 'New', look: 'm', seed: 2, at: 9, owner: 'sess' },
          '/bad': { name: '', look: 'f', seed: 1 },
        },
      }),
    );
    expect([...snapshot.rooms.keys()]).toEqual(['C:/proj']);
    expect(snapshot.rooms.get('C:/proj')).toEqual({ name: 'New', look: 'm', seed: 2, at: 9, owner: 'sess' });
  });

  it('throws when the JSON is unreadable', () => {
    expect(() => parseNamesFile('{')).toThrow();
  });
});
