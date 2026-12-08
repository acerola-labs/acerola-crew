// Types of the office layout. Layout modules are PURE (no DOM): they produce descriptions that the renderer turns into pixels and
// the simulation uses for paths and points of interest.
import type { Dir, FloorKind, FurnitureKind, WallStyle } from '../../art/api.type';

/** What an area of the building is. */
export type AreaKind = 'reception' | 'restroom' | 'cafe' | 'lounge' | 'room' | 'corridor';

/** Rectangle in tiles (absolute world coordinates). */
export interface TileRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A placed floor furniture item. */
export interface FurniturePlacement {
  id: string;
  kind: FurnitureKind;
  variant?: string;
  /** Top-left corner of the footprint, in absolute tiles. */
  tx: number;
  ty: number;
  /** Drawing offset in px (e.g. a chair centered on a 2-tile desk). Does not affect the footprint. */
  dx?: number;
  dy?: number;
  /** Relative order in the assembly animation (0..1). */
  order: number;
  /** For desks: the seat index (the screen follows the activity of whoever sits there). */
  seat?: string;
}

/** A wall-mounted item. `cx` = center in world px; `baseY` = baseboard line in px. */
export interface WallItemPlacement {
  id: string;
  kind: FurnitureKind;
  variant?: string;
  cx: number;
  baseY: number;
  /** 'face' = face of the north wall; 'south' = on top of the south wall's low parapet. */
  on: 'face' | 'south';
  order: number;
}

/** A doorway cut into a wall: start x and width, in world px. */
export interface Doorway {
  x: number;
  w: number;
}

/** A stretch of wall in world px. */
export type WallSegment =
  | { kind: 'face'; x: number; y: number; w: number; style: WallStyle; doorways?: Doorway[] }
  | { kind: 'south'; x: number; y: number; w: number; style: WallStyle; doorways?: Doorway[] }
  | { kind: 'cap'; x: number; y: number; w: number; h: number; style: WallStyle };

/** A rectangle of floor in world px, drawn with one floor kind. */
export interface FloorPatch {
  kind: FloorKind;
  /** World px. */
  x: number;
  y: number;
  w: number;
  h: number;
  seed: number;
  tint?: string;
  tint2?: string;
}

/** A rug in world px. */
export interface RugPatch {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  seed: number;
}

/** What a point of interest is for. */
export type SpotKind =
  | 'desk' // workstation (desk + chair)
  | 'stool' // stool at the meeting table
  | 'nook' // armchair/beanbag inside a project room (extra workstation, with a laptop)
  | 'stand' // standing spot inside the room (work without a desk)
  | 'switch' // light switch
  | 'whiteboard'
  | 'coffee'
  | 'water'
  | 'snack'
  | 'fridge'
  | 'cafe_seat'
  | 'sofa'
  | 'armchair'
  | 'beanbag'
  | 'bench'
  | 'pingpong'
  | 'arcade'
  | 'shelf'
  | 'window'
  | 'stall'
  | 'sink'
  | 'elevator'
  | 'talk'
  | 'watch'; // standing spot of the cheering crowd (watching a match)

/**
 * Point of interest. The character walks to the walkable approach tile (tx, ty) and then "snaps" to the final position (x, y) in
 * px, facing `dir`.
 */
export interface SpotDef {
  id: string;
  kind: SpotKind;
  areaId: string;
  tx: number;
  ty: number;
  x: number;
  y: number;
  dir: Dir;
  seated?: boolean;
  /** Associated furniture (chair, machine, stall...). */
  furnitureId?: string;
  /** Depth to use while occupied (seats: right after the furniture). */
  sortY?: number;
  /** Paired spots (ping-pong, conversation) share the group. */
  group?: string;
  /** Desk whose screen follows whoever sits here. */
  deskId?: string;
  /** Order of preference (desks). */
  rank?: number;
  /** Side of the island: 'S' = back to the camera (screen visible), 'N' = facing the camera (desk_back). */
  side?: 'S' | 'N';
}

/** Everything that makes up one area of the building: floors, walls, furniture, spots and walkable tiles. */
export interface AreaLayout {
  id: string;
  kind: AreaKind;
  /** The area's rectangle in absolute tiles. */
  rect: TileRect;
  floors: FloorPatch[];
  rugs: RugPatch[];
  walls: WallSegment[];
  wallItems: WallItemPlacement[];
  furniture: FurniturePlacement[];
  spots: SpotDef[];
  /** Walkable tiles (absolute), apart from the ones blocked by furniture. */
  walkable: TileRect[];
  /** Explicitly blocked tiles (partitions drawn as floor, etc.). */
  blocked?: TileRect[];
  /** The door's tiles (absolute). */
  door?: TileRect;
  /** For project rooms: the side of the corridor it is on. */
  side?: 'north' | 'south';
  /** Tint (hex color) applied lightly over the floor, so each room has its own identity. */
  floorTint?: string;
  /** Rectangle (px) darkened when the light is off. */
  shade?: { x: number; y: number; w: number; h: number };
  /** Id of the wall item that is the name sign. */
  signId?: string;
}

/** An exterior decorative element (tree, bush, lamp post...) drawn by the world itself. */
export interface ExteriorProp {
  kind: 'tree' | 'pine' | 'bush' | 'flowers' | 'lamp' | 'bench' | 'rock' | 'hedge' | 'parasol' | 'totem' | 'paving';
  /** World px: bottom center point (base). */
  x: number;
  y: number;
  seed: number;
  /** The slot it belongs to (disappears when there is a room there). */
  slot?: number;
  /** The opposite: only shown when there IS a room in this slot (e.g. the hedge that closes the garden path). */
  whenRoom?: number;
}
