import { describe, expect, it } from 'vitest';
import type { SpotDef } from '../layout/types.type';
import { SpotRegistry } from './spots.module';

function spot(id: string, kind: SpotDef['kind'], extra: Partial<SpotDef> = {}): SpotDef {
  return { id, kind, areaId: 'a', tx: 0, ty: 0, x: 0, y: 0, dir: 'up', ...extra };
}

describe('spot registry: closest and group lookups', () => {
  it('findFree returns the closest free spot to `near`', () => {
    const registry = new SpotRegistry();
    registry.setSpots([spot('far', 'coffee', { tx: 20 }), spot('close', 'coffee', { tx: 2 }), spot('mid', 'coffee', { tx: 9 })]);
    expect(registry.findFree('coffee', { near: { tx: 0, ty: 0 } })?.id).toBe('close');
    registry.reserve('close', 'someone');
    expect(registry.findFree('coffee', { near: { tx: 0, ty: 0 } })?.id).toBe('mid');
    expect(registry.findFree('coffee', { near: { tx: 0, ty: 0 }, by: 'someone' })?.id).toBe('close');
  });

  it('findFree with an rng draws among the 3 closest only', () => {
    const registry = new SpotRegistry();
    registry.setSpots([0, 1, 2, 3, 4].map((tx) => spot(`s${tx}`, 'window', { tx })));
    expect(registry.findFree('window', { near: { tx: 0, ty: 0 }, rng: () => 0.99 })?.id).toBe('s2');
    expect(registry.findFree('window', { near: { tx: 0, ty: 0 }, rng: () => 0 })?.id).toBe('s0');
  });

  it('findFree honours the filter and returns null when nothing is left', () => {
    const registry = new SpotRegistry();
    registry.setSpots([spot('a1', 'shelf', { areaId: 'x' }), spot('b1', 'shelf', { areaId: 'y' })]);
    expect(registry.findFree('shelf', { filter: (s) => s.areaId === 'y' })?.id).toBe('b1');
    expect(registry.findFree('shelf', { filter: () => false })).toBeNull();
    expect(registry.findFree('arcade')).toBeNull();
  });

  it('findFreeGroup skips incomplete pairs, reserved members and filtered groups', () => {
    const registry = new SpotRegistry();
    registry.setSpots([
      spot('lone', 'pingpong', { group: 'g0' }),
      spot('p1a', 'pingpong', { group: 'g1' }),
      spot('p1b', 'pingpong', { group: 'g1' }),
      spot('p2a', 'pingpong', { group: 'g2' }),
      spot('p2b', 'pingpong', { group: 'g2' }),
    ]);
    registry.reserve('p1b', 'someone');
    const group = registry.findFreeGroup('pingpong', { rng: () => 0 });
    expect(group?.map((s) => s.id)).toEqual(['p2a', 'p2b']);
    expect(registry.findFreeGroup('pingpong', { filter: () => false })).toBeNull();
  });
});
