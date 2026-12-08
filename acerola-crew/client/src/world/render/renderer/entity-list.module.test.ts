import { describe, expect, it } from 'vitest';
import { EntityKind } from './entity-kind.data';
import { EntityList } from './entity-list.module';

describe('entity list', () => {
  it('sorts from far to near and, at equal depth, by kind', () => {
    const list = new EntityList();
    list.claim(EntityKind.Char, 10, null);
    list.claim(EntityKind.FurnBase, 10, null);
    list.claim(EntityKind.Prop, 5, null);
    list.sort();
    expect(list.entries.map((entity) => [entity.y, entity.kind])).toEqual([
      [5, EntityKind.Prop],
      [10, EntityKind.FurnBase],
      [10, EntityKind.Char],
    ]);
  });

  it('reuses the pooled entries after a reset and clears what the previous frame set', () => {
    const list = new EntityList();
    const first = list.claim(EntityKind.Car, 1, null);
    first.scale = 0.5;
    list.reset();
    expect(list.entries).toHaveLength(0);
    const second = list.claim(EntityKind.Prop, 2, null);
    expect(second).toBe(first);
    expect([second.kind, second.y, second.scale, second.area]).toEqual([EntityKind.Prop, 2, 1, null]);
  });
});
