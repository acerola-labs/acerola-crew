import type { EntityKind } from './entity-kind.data';
import type { Entity } from './entity.type';

/** The depth-sorted list of what is drawn in one frame. The entries are pooled: nothing is allocated per frame once it is warm. */
export class EntityList {
  /** The entries of this frame (sorted after `sort`). */
  readonly entries: Entity[] = [];
  private readonly pool: Entity[] = [];
  private used = 0;

  /** Empties the list for a new frame (the entries stay in the pool). */
  reset(): void {
    this.entries.length = 0;
    this.used = 0;
  }

  /** Adds an entity to the frame and returns it, with no area and full scale: the caller sets what differs. */
  claim(kind: EntityKind, y: number, ref: Entity['ref']): Entity {
    let slot = this.pool[this.used];
    if (!slot) this.pool[this.used] = slot = { kind, y, ref, area: null, scale: 1 };
    else {
      slot.kind = kind;
      slot.y = y;
      slot.ref = ref;
      slot.area = null;
      slot.scale = 1;
    }
    this.used++;
    this.entries.push(slot);
    return slot;
  }

  /** Orders the entries from the farthest to the nearest (equal depths: lower kind first). The sort is stable. */
  sort(): void {
    this.entries.sort((first, second) => first.y - second.y || first.kind - second.kind);
  }
}
