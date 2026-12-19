import { describe, expect, it } from 'vitest';
import type { Appearance } from '../api.type';
import { appearanceFromSeed, editorConflict, editorOptions, fitToOptions } from './appearance.util';

const BASE: Appearance = { ...appearanceFromSeed(5, { look: 'm' }), hairStyle: 'short', accessory: 'none' };

describe('editorConflict', () => {
  it('rejects caps and beanies over tall hair, and bows over short hair', () => {
    expect(editorConflict({ ...BASE, hairStyle: 'afro' }, 'accessory', 'cap')).toBeTruthy();
    expect(editorConflict({ ...BASE, hairStyle: 'bun' }, 'accessory', 'beanie')).toBeTruthy();
    expect(editorConflict({ ...BASE, hairStyle: 'bald' }, 'accessory', 'bow')).toBeTruthy();
  });

  it('rejects the matching hair styles when the accessory is already chosen', () => {
    expect(editorConflict({ ...BASE, accessory: 'cap' }, 'hairStyle', 'mohawk')).toBeTruthy();
    expect(editorConflict({ ...BASE, accessory: 'bow' }, 'hairStyle', 'buzz')).toBeTruthy();
  });

  it('allows every other combination', () => {
    expect(editorConflict(BASE, 'accessory', 'cap')).toBeUndefined();
    expect(editorConflict({ ...BASE, hairStyle: 'afro' }, 'accessory', 'bow')).toBeUndefined();
    expect(editorConflict({ ...BASE, accessory: 'cap' }, 'hairStyle', 'bald')).toBeUndefined();
    expect(editorConflict({ ...BASE, accessory: 'cap' }, 'skin', 'any')).toBeUndefined();
  });
});

describe('editorOptions', () => {
  it('uses dedicated clothing palettes for shirt_tie and jacket, and the default one otherwise', () => {
    const shirt = editorOptions({ ...BASE, topStyle: 'shirt_tie' });
    const jacket = editorOptions({ ...BASE, topStyle: 'jacket' });
    const tshirt = editorOptions({ ...BASE, topStyle: 'tshirt' });
    expect(shirt.top).not.toEqual(tshirt.top);
    expect(jacket.top).not.toEqual(tshirt.top);
    expect(shirt.topAccent).not.toEqual(tshirt.topAccent);
    expect(editorOptions({ ...BASE, topStyle: 'hoodie' }).top).toEqual(tshirt.top);
  });
});

describe('fitToOptions', () => {
  it('moves colors missing from the new palette to its first color and keeps valid ones', () => {
    const fitted = fitToOptions({ ...BASE, topStyle: 'shirt_tie', top: '#123456' });
    expect(fitted.top).toBe(editorOptions(fitted).top[0]);
    const kept = fitToOptions(fitted);
    expect(kept).toEqual(fitted);
  });
});
