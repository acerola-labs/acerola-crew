// Tests of the furniture option normalisation and of the kind dispatch.
import { describe, expect, it } from 'vitest';
import { FURNITURE, type FurnitureKind } from '../api.type';
import { normalizeFurniture, renderFurniture } from './render-furniture.module';

const KINDS = Object.keys(FURNITURE) as FurnitureKind[];

describe('normalizeFurniture', () => {
  it('replaces an unknown variant by the first one and drops variants of kinds without any', () => {
    expect(normalizeFurniture('desk', 'nope').variant).toBe('wood');
    expect(normalizeFurniture('desk', 'dark').variant).toBe('dark');
    expect(normalizeFurniture('printer', 'dark').variant).toBeUndefined();
  });

  it('clamps the state to the states of the kind', () => {
    expect(normalizeFurniture('elevator', undefined, 99).state).toBe(4);
    expect(normalizeFurniture('elevator', undefined, -3).state).toBe(0);
    expect(normalizeFurniture('printer', undefined, 5).state).toBe(0);
  });

  it('wraps the seed into the variations of the kind (negative seeds too)', () => {
    expect(normalizeFurniture('desk', undefined, 0, 7).vseed).toBe(1);
    expect(normalizeFurniture('desk', undefined, 0, -1).vseed).toBe(5);
    expect(normalizeFurniture('printer', undefined, 0, 7).vseed).toBe(0);
  });
});

describe('renderFurniture', () => {
  it('draws every kind of the catalogue', () => {
    for (const kind of KINDS) {
      const sprite = renderFurniture(kind);
      expect(sprite.base.buf.w, kind).toBeGreaterThan(0);
      expect(sprite.base.buf.h, kind).toBeGreaterThan(0);
    }
  });

  it('exposes the dynamic screen region of the desk and the front layer of seats seen from behind', () => {
    expect(renderFurniture('desk').base.rects?.screen).toBeDefined();
    expect(renderFurniture('sofa', 'up').front).toBeDefined();
    expect(renderFurniture('sofa', 'down').front).toBeUndefined();
  });
});
