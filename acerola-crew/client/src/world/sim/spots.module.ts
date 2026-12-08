// Registry of spots with reservations (1 occupant per spot) and lookup of free alternatives.
import type { SpotDef, SpotKind } from '../layout/types.type';

/** A tile position, for distance-based lookups. */
interface TilePoint {
  tx: number;
  ty: number;
}

/** Options of `findFree`: where to search near, an extra filter, who is asking and an rng to vary the pick. */
interface FindFreeOptions {
  near?: TilePoint;
  filter?: (spot: SpotDef) => boolean;
  by?: string;
  rng?: () => number;
}

/** Options of `findFreeGroup`: an rng to pick among the groups and a filter over a whole group. */
interface FindFreeGroupOptions {
  rng?: () => number;
  filter?: (group: readonly SpotDef[]) => boolean;
}

/** How many of the closest candidates `findFree` draws from when it is given an rng. */
const NEAREST_POOL = 3;

/** Appends `value` to the list stored under `key`, creating the list on first use. */
function pushInto<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Every spot of the building, who reserved each one, and indexes by kind and by group. */
export class SpotRegistry {
  private spots = new Map<string, SpotDef>();
  private owners = new Map<string, string>();
  private byKind = new Map<SpotKind, SpotDef[]>();
  private byGroup = new Map<string, SpotDef[]>();

  /** Replaces the set of spots keeping the reservations of those that still exist. Returns the lost reservations. */
  setSpots(spots: Iterable<SpotDef>): { spotId: string; owner: string }[] {
    this.spots.clear();
    this.byKind.clear();
    this.byGroup.clear();
    for (const spot of spots) {
      this.spots.set(spot.id, spot);
      pushInto(this.byKind, spot.kind, spot);
      if (spot.group) pushInto(this.byGroup, spot.group, spot);
    }
    const lost: { spotId: string; owner: string }[] = [];
    for (const [spotId, owner] of this.owners) {
      if (!this.spots.has(spotId)) {
        lost.push({ spotId, owner });
        this.owners.delete(spotId);
      }
    }
    return lost;
  }

  get(id: string | null | undefined): SpotDef | undefined {
    return id ? this.spots.get(id) : undefined;
  }

  all(): IterableIterator<SpotDef> {
    return this.spots.values();
  }

  ofKind(kind: SpotKind): readonly SpotDef[] {
    return this.byKind.get(kind) ?? [];
  }

  group(group: string): readonly SpotDef[] {
    return this.byGroup.get(group) ?? [];
  }

  ownerOf(id: string): string | undefined {
    return this.owners.get(id);
  }

  isFree(id: string, requester?: string): boolean {
    const owner = this.owners.get(id);
    return owner === undefined || owner === requester;
  }

  reserve(id: string, requester: string): boolean {
    if (!this.spots.has(id) || !this.isFree(id, requester)) return false;
    this.owners.set(id, requester);
    return true;
  }

  release(id: string | null | undefined, requester: string): void {
    if (id && this.owners.get(id) === requester) this.owners.delete(id);
  }

  releaseAll(requester: string): void {
    for (const [id, owner] of this.owners) if (owner === requester) this.owners.delete(id);
  }

  /** Spots reserved by someone. */
  reservedBy(requester: string): string[] {
    const out: string[] = [];
    for (const [id, owner] of this.owners) if (owner === requester) out.push(id);
    return out;
  }

  /**
   * Free spot of a kind, the closest to `near` (Manhattan distance in tiles), optionally filtered. With `rng`, draws among
   * the 3 closest to vary the destination.
   */
  findFree(kind: SpotKind, opts: FindFreeOptions = {}): SpotDef | null {
    const list = this.byKind.get(kind);
    if (!list) return null;
    const candidates: { spot: SpotDef; distance: number }[] = [];
    for (const spot of list) {
      if (!this.isFree(spot.id, opts.by)) continue;
      if (opts.filter && !opts.filter(spot)) continue;
      const distance = opts.near ? Math.abs(spot.tx - opts.near.tx) + Math.abs(spot.ty - opts.near.ty) : 0;
      candidates.push({ spot, distance });
    }
    if (!candidates.length) return null;
    candidates.sort((first, second) => first.distance - second.distance);
    if (opts.rng) return candidates[Math.floor(opts.rng() * Math.min(NEAREST_POOL, candidates.length))].spot;
    return candidates[0].spot;
  }

  /** Whether a group is a complete pair that nobody has reserved and that passes the filter. */
  private groupUsable(group: readonly SpotDef[], opts: FindFreeGroupOptions): boolean {
    if (group.length < 2 || !group.every((spot) => this.isFree(spot.id))) return false;
    return !opts.filter || opts.filter(group);
  }

  /** Group (pair) of a kind that is completely free: returns the spots of the group. */
  findFreeGroup(kind: SpotKind, opts: FindFreeGroupOptions = {}): readonly SpotDef[] | null {
    const groups: (readonly SpotDef[])[] = [];
    const seen = new Set<string>();
    for (const spot of this.byKind.get(kind) ?? []) {
      if (!spot.group || seen.has(spot.group)) continue;
      seen.add(spot.group);
      const group = this.group(spot.group);
      if (this.groupUsable(group, opts)) groups.push(group);
    }
    if (!groups.length) return null;
    return groups[Math.floor((opts.rng ?? Math.random)() * groups.length)];
  }
}
