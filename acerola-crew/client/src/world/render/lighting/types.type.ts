// Shared types of the lighting passes (the scene they read and the rectangles they work on).
import type { ScreenMode } from '../../../art/api.type';
import type { ExteriorLayout, SlotShell } from '../../layout/exterior.module';
import type { RoomState } from '../../sim/room-state.module';
import type { AreaVis, FurnVis, WallVis } from '../scene/scene.component';

/** What the lighting needs from the renderer (satisfied by the Renderer itself). */
export interface LightScene {
  readonly areas: ReadonlyMap<string, AreaVis>;
  readonly exterior: ExteriorLayout;
  readonly shells: readonly SlotShell[];
  readonly shellWindows: readonly WallVis[];
  readonly cars: readonly { x: number; y: number; dir: 1 | -1 }[];
  roomInSlot(slot: number): RoomState | undefined;
  deskScreen(furniture: FurnVis, area: AreaVis): ScreenMode;
}

/** Visible rectangle (world px). */
export interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A plain rectangle in world px. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
