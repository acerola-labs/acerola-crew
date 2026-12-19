// What every step of a project room's layout shares: the area builder behind a mirroring facade, the seeded random picker and the theme.
// Coordinates are written for the island on the left; when the room is mirrored the facade flips columns, directions and offsets.
import { FURNITURE, type Dir, type FurnitureKind, type RoomTheme } from '../../../art/api.type';
import { mulberry32 } from '../../../../../shared/hash.util';
import { COL_W } from '../../constants.data';
import { AreaBuilder, type FurnOpts, type LocalRect, type SeatSpec, type SpotSpec, type WallItemOpts } from '../builder.module';
import { slotRect, slotSide, type Side } from '../geometry.util';
import type { SpotDef, SpotKind, TileRect } from '../types.type';
import { roomVariant, type RoomVariant } from './variant.util';

/** The input of a project room. */
export interface RoomInput {
  id: string;
  slot: number;
  seed: number;
}

/** A seat spec in the room's own (unmirrored) coordinates; `variantIsDir` makes the furniture variant the (mirrored) direction itself. */
export interface RoomSeatSpec extends SeatSpec {
  variantIsDir?: boolean;
}

const ROOM_SEED_SALT = 0x5eed;
const OPPOSITE_SIDE: Partial<Record<Dir, Dir>> = { left: 'right', right: 'left' };

/** The area builder seen through the mirror: every call takes coordinates of the unmirrored room. */
export class MirroredRoom {
  constructor(
    readonly builder: AreaBuilder,
    private readonly mirrored: boolean,
  ) {}

  /** Column of a footprint `width` tiles wide after the mirror. */
  flipColumn(column: number, width = 1): number {
    return this.mirrored ? COL_W - column - width : column;
  }

  /** Facing direction after the mirror (left and right swap). */
  flipDir(dir: Dir): Dir {
    return this.mirrored ? (OPPOSITE_SIDE[dir] ?? dir) : dir;
  }

  /** Horizontal pixel offset after the mirror. */
  flipOffset(offset: number | undefined): number | undefined {
    return offset === undefined || !this.mirrored ? offset : -offset;
  }

  /** A floor furniture item at (column, row). */
  furn(kind: FurnitureKind, column: number, row: number, opts: FurnOpts = {}): string {
    return this.builder.furn(kind, this.flipColumn(column, FURNITURE[kind].footprint.w), row, { ...opts, dx: this.flipOffset(opts.dx) });
  }

  /** A spot at (column, row). */
  spot(kind: SpotKind, column: number, row: number, spec: SpotSpec): SpotDef {
    return this.builder.spot(kind, this.flipColumn(column), row, { ...spec, dir: this.flipDir(spec.dir), dx: this.flipOffset(spec.dx) });
  }

  /** A seat at (column, row). */
  seat(kind: SpotKind, column: number, row: number, spec: RoomSeatSpec): SpotDef {
    const { variantIsDir, ...seatSpec } = spec;
    const dir = this.flipDir(spec.dir);
    return this.builder.seat(kind, this.flipColumn(column), row, {
      ...seatSpec,
      dir,
      variant: variantIsDir ? dir : spec.variant,
      dx: this.flipOffset(spec.dx),
    });
  }

  /** A wall item centered on column `centerX`. */
  wallItem(kind: FurnitureKind, centerX: number, variant?: string, opts: WallItemOpts = {}): string {
    return this.builder.wall(kind, this.mirrored ? COL_W - centerX : centerX, variant, opts);
  }

  /** A rug covering `rect`. */
  rug(rect: LocalRect, color: string, seed: number): void {
    this.builder.rug({ ...rect, lx: this.flipColumn(rect.lx, rect.w) }, color, seed);
  }
}

/** Everything the layout steps of one room need. */
export interface RoomContext {
  room: MirroredRoom;
  builder: AreaBuilder;
  theme: RoomTheme;
  seed: number;
  variant: RoomVariant;
  rect: TileRect;
  side: Side;
  /** North-side rooms have the door on the south wall; south-side rooms, on the north face. */
  north: boolean;
  /** Picks one item of a list with the room's seeded random generator. */
  pick: <T>(items: readonly T[]) => T;
  /** The room's seeded random generator (the same one `pick` draws from). */
  rng: () => number;
}

/** Creates the context of a room: builder, mirror, seeded random generator and theme. */
export function createRoomContext(input: RoomInput, theme: RoomTheme): RoomContext {
  const rect = slotRect(input.slot);
  const side = slotSide(input.slot);
  const rng = mulberry32(input.seed ^ ROOM_SEED_SALT);
  const variant = roomVariant(input.seed);
  const builder = new AreaBuilder(input.id, 'room', rect);
  builder.area.side = side;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rng() * items.length) % items.length];
  return {
    room: new MirroredRoom(builder, variant.mirror),
    builder,
    theme,
    seed: input.seed,
    variant,
    rect,
    side,
    north: side === 'north',
    pick,
    rng,
  };
}
