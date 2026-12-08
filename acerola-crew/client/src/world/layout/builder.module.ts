// Area builder in LOCAL coordinates (tiles relative to the corner of the area).
// Converts everything to absolute coordinates and registers spots consistently.
import { FURNITURE, type Dir, type FloorKind, type FurnitureKind, type WallStyle } from '../../art/api.type';
import { FOOT_DX, FOOT_DY, TILE } from '../constants.data';
import type { AreaKind, AreaLayout, Doorway, FurniturePlacement, SpotDef, SpotKind, TileRect } from './types.type';

/** Feet of someone seated: px above the base of the seat. */
export const SEAT_FOOT_DY = 3;
/** Extra depth of someone seated (right after the seat, before the backrest). */
export const SEATED_SORT_BIAS = 0.25;
/** Row, in local tiles, where the base of a north wall face sits. */
const FACE_BASE_ROW = 2;
/** Draw order of a furniture or wall item that does not say one. */
const DEFAULT_ORDER = 0.5;

/** Rectangle in local tiles (relative to the corner of the area; fractions allowed). */
export interface LocalRect {
  lx: number;
  ly: number;
  w: number;
  h: number;
}

/** A horizontal stretch in local tiles, optionally at a given row (`ly`). */
export interface LocalSpan {
  lx: number;
  w: number;
  ly?: number;
}

/** A doorway in local tiles: start column and width. */
export interface LocalDoorway {
  lx: number;
  w: number;
}

/** Optional tints of a floor patch. */
export interface FloorTints {
  tint?: string;
  tint2?: string;
}

/** Options of a wall-mounted item. */
export interface WallItemOpts {
  /** Local row of the baseboard (default 2 = base of the north face). */
  ly?: number;
  on?: 'face' | 'south';
  order?: number;
}

/** Options of a floor furniture item. */
export interface FurnOpts {
  variant?: string;
  /** Drawing offset in px. */
  dx?: number;
  dy?: number;
  order?: number;
  seat?: string;
}

/** Options of a spot. */
export interface SpotOpts {
  /** Offset of the final position (px). */
  dx?: number;
  dy?: number;
  seated?: boolean;
  furnitureId?: string;
  sortY?: number;
  group?: string;
  deskId?: string;
  rank?: number;
  side?: 'S' | 'N';
  /** Absolute final position in px (replaces the computation from the tile). */
  x?: number;
  y?: number;
}

/** What a spot needs: the options plus the direction the character faces. */
export interface SpotSpec extends SpotOpts {
  dir: Dir;
}

/** What a seat needs: a spot spec plus the furniture it is, or the id of the one it shares. */
export interface SeatSpec extends SpotSpec {
  /** The furniture kind of the seat. */
  furniture: FurnitureKind;
  variant?: string;
  order?: number;
  /** The seat is part of an already placed furniture (`furnitureId`): no new furniture is added. */
  noFurniture?: boolean;
}

/** Builds one area from local tile coordinates: floors, walls, furniture, spots and walkable tiles. */
export class AreaBuilder {
  readonly area: AreaLayout;
  private seq = 0;

  constructor(id: string, kind: AreaKind, rect: TileRect) {
    this.area = { id, kind, rect, floors: [], rugs: [], walls: [], wallItems: [], furniture: [], spots: [], walkable: [] };
  }

  /** Absolute tile column of the area left edge. */
  get x0(): number {
    return this.area.rect.x;
  }

  /** Absolute tile row of the area top edge. */
  get y0(): number {
    return this.area.rect.y;
  }

  /** Absolute px of a local column in tiles (fractions allowed). */
  px(localX: number): number {
    return (this.x0 + localX) * TILE;
  }

  /** Absolute px of a local row in tiles (fractions allowed). */
  py(localY: number): number {
    return (this.y0 + localY) * TILE;
  }

  /** Adds a floor patch. */
  floor(kind: FloorKind, rect: LocalRect, seed: number, tints: FloorTints = {}): this {
    this.area.floors.push({
      kind,
      x: this.px(rect.lx),
      y: this.py(rect.ly),
      w: rect.w * TILE,
      h: rect.h * TILE,
      seed,
      tint: tints.tint,
      tint2: tints.tint2,
    });
    return this;
  }

  /** Adds a rug. */
  rug(rect: LocalRect, color: string, seed: number): this {
    this.area.rugs.push({
      x: Math.round(this.px(rect.lx)),
      y: Math.round(this.py(rect.ly)),
      w: Math.round(rect.w * TILE),
      h: Math.round(rect.h * TILE),
      color,
      seed,
    });
    return this;
  }

  /** Face of the north wall (2 tiles tall) across a span (local tiles, fractions allowed). */
  face(span: LocalSpan, style: WallStyle, doorways: LocalDoorway[] = []): this {
    this.area.walls.push({
      kind: 'face',
      x: this.px(span.lx),
      y: this.py(span.ly ?? 0),
      w: span.w * TILE,
      style,
      doorways: this.doors(doorways),
    });
    return this;
  }

  /** Low south wall across a span, at the row `span.ly`. */
  south(span: LocalSpan & { ly: number }, style: WallStyle, doorways: LocalDoorway[] = []): this {
    this.area.walls.push({
      kind: 'south',
      x: this.px(span.lx),
      y: this.py(span.ly),
      w: span.w * TILE,
      style,
      doorways: this.doors(doorways),
    });
    return this;
  }

  /** Wall end cap. */
  cap(rect: LocalRect, style: WallStyle): this {
    this.area.walls.push({ kind: 'cap', x: this.px(rect.lx), y: this.py(rect.ly), w: rect.w * TILE, h: rect.h * TILE, style });
    return this;
  }

  /** Doorways in absolute px, or nothing when there are none. */
  private doors(list: LocalDoorway[]): Doorway[] | undefined {
    return list.length ? list.map((door) => ({ x: this.px(door.lx), w: door.w * TILE })) : undefined;
  }

  /** Wall item centered on `lcx` (local tiles). Returns its id. */
  wall(kind: FurnitureKind, lcx: number, variant?: string, opts: WallItemOpts = {}): string {
    const id = `${this.area.id}#w${this.seq++}:${kind}`;
    this.area.wallItems.push({
      id,
      kind,
      variant,
      cx: Math.round(this.px(lcx)),
      baseY: this.py(opts.ly ?? FACE_BASE_ROW),
      on: opts.on ?? 'face',
      order: opts.order ?? DEFAULT_ORDER,
    });
    return id;
  }

  /** Floor furniture with the top-left corner of its footprint at (localX, localY). Returns its id. */
  furn(kind: FurnitureKind, localX: number, localY: number, opts: FurnOpts = {}): string {
    const id = `${this.area.id}#f${this.seq++}:${kind}`;
    const placement: FurniturePlacement = {
      id,
      kind,
      variant: opts.variant,
      tx: this.x0 + localX,
      ty: this.y0 + localY,
      dx: opts.dx,
      dy: opts.dy,
      order: opts.order ?? DEFAULT_ORDER,
      seat: opts.seat,
    };
    this.area.furniture.push(placement);
    return id;
  }

  /** Spot approached from the local tile (localX, localY). The default final position puts the feet on the tile. */
  spot(kind: SpotKind, localX: number, localY: number, spec: SpotSpec): SpotDef {
    const tileX = this.x0 + localX;
    const tileY = this.y0 + localY;
    const spot: SpotDef = {
      id: `${this.area.id}#s${this.seq++}:${kind}`,
      kind,
      areaId: this.area.id,
      tx: tileX,
      ty: tileY,
      x: spec.x ?? tileX * TILE + FOOT_DX + (spec.dx ?? 0),
      y: spec.y ?? tileY * TILE + FOOT_DY + (spec.dy ?? 0),
      dir: spec.dir,
      seated: spec.seated,
      furnitureId: spec.furnitureId,
      sortY: spec.sortY,
      group: spec.group,
      deskId: spec.deskId,
      rank: spec.rank,
      side: spec.side,
    };
    this.area.spots.push(spot);
    return spot;
  }

  /**
   * Seat (chair, stool, armchair...) on the local tile (localX, localY). The character approaches through the seat tile itself and snaps
   * to the seat position (with an optional `dx` in px).
   */
  seat(kind: SpotKind, localX: number, localY: number, spec: SeatSpec): SpotDef {
    const furnitureId = spec.noFurniture
      ? spec.furnitureId
      : this.furn(spec.furniture, localX, localY, { variant: spec.variant, dx: spec.dx, order: spec.order });
    const base = this.py(localY + 1);
    return this.spot(kind, localX, localY, {
      ...spec,
      furnitureId,
      seated: true,
      x: this.px(localX) + TILE / 2 + (spec.dx ?? 0),
      y: base - SEAT_FOOT_DY + (spec.dy ?? 0),
      sortY: base + SEATED_SORT_BIAS,
    });
  }

  /** Marks a rectangle of local tiles as walkable. */
  walk(localX: number, localY: number, w: number, h: number): this {
    this.area.walkable.push({ x: this.x0 + localX, y: this.y0 + localY, w, h });
    return this;
  }

  /** Marks a rectangle of local tiles as blocked. */
  block(localX: number, localY: number, w: number, h: number): this {
    (this.area.blocked ??= []).push({ x: this.x0 + localX, y: this.y0 + localY, w, h });
    return this;
  }

  /** The finished area. */
  build(): AreaLayout {
    return this.area;
  }
}

/** Whether a floor furniture kind blocks the tiles it stands on. */
export function furnitureBlocks(kind: FurnitureKind): boolean {
  const def = FURNITURE[kind];
  return def.mount === 'floor' && def.blocks;
}

/** Whether a floor furniture kind is a seat (walkable, but avoided by the A* search). */
export function furnitureIsSeat(kind: FurnitureKind): boolean {
  const def = FURNITURE[kind];
  return def.mount === 'floor' && !!def.seat;
}
