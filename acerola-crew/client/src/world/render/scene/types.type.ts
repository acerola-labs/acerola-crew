// Visual representation types of an area: the furniture, wall items and cached layers the renderer draws each frame.
import type { FurnitureKind, FurnitureSprites } from '../../../art/api.type';
import type { AreaLayout } from '../../layout/types.type';
import type { RoomState } from '../../sim/room-state.module';

/** A rectangle in pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A furniture piece ready to draw: where it stands and its lazily resolved sprites. */
export interface FurnVis {
  id: string;
  kind: FurnitureKind;
  variant?: string;
  seed: number;
  /** Anchor in the world (bottom center of the footprint + offset). */
  ax: number;
  ay: number;
  order: number;
  areaId: string;
  /** Desk: the spot of the seat whose activity shows on the screen. */
  seatSpot?: string;
  /** Sprites per state (resolved on demand). */
  states: (FurnitureSprites | null | undefined)[];
}

/** A wall item (window, clock, painting...) ready to draw. */
export interface WallVis {
  id: string;
  kind: FurnitureKind;
  variant?: string;
  seed: number;
  cx: number;
  baseY: number;
  on: 'face' | 'south';
  order: number;
  areaId: string;
}

/** Everything the renderer keeps about one area: cached floor and wall layers plus the per-frame lists. */
export interface AreaVis {
  id: string;
  layout: AreaLayout;
  room?: RoomState;
  px: Box;
  floor: HTMLCanvasElement;
  walls: HTMLCanvasElement;
  furniture: FurnVis[];
  wallItems: WallVis[];
  sign?: WallVis;
  version: number;
}
