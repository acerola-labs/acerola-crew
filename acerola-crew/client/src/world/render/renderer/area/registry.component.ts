import type { SeasonalTheme } from '../../../api.module';
import type { RoomState } from '../../../sim/room-state.module';
import { buildAreaVis, type AreaVis, type WallVis } from '../../scene/scene.component';
import type { WorldServices } from '../world-services.type';

/** What changed since the areas were last built. */
export interface AreaSyncRequest {
  theme: SeasonalTheme;
  /** The art, the assets or the seasonal theme changed: everything is built again. */
  rebuildAll: boolean;
}

/** Id of the reception, whose wall holds the elevator doors. */
const RECEPTION_ID = 'core:recepcao';

/** Owner of the visual record (`AreaVis`) of every area of the building, kept in step with the simulation. */
export class AreaRegistry {
  readonly areas = new Map<string, AreaVis>();
  /** The elevator doors of the reception, in the order of the simulation's elevators. */
  elevatorDoors: WallVis[] = [];
  private readonly occupiedSlots = new Set<number>();
  private layoutVersion = -1;

  constructor(private readonly services: WorldServices) {}

  /** Keeps the caches and the visuals consistent with the current building. */
  sync(request: AreaSyncRequest): void {
    const { sim } = this.services;
    if (this.layoutVersion !== sim.layoutVersion || request.rebuildAll) {
      this.layoutVersion = sim.layoutVersion;
      this.syncCoreAreas(request);
    }
    this.syncRooms(request);
  }

  /** The room that occupies a slot, if any. */
  roomInSlot(slot: number): RoomState | undefined {
    if (!this.occupiedSlots.has(slot)) return undefined;
    for (const room of this.services.sim.rooms.values()) if (room.slot === slot && room.present) return room;
    return undefined;
  }

  private build(layout: AreaVis['layout'], room: RoomState | undefined, theme: SeasonalTheme): AreaVis {
    return buildAreaVis(this.services.art, layout, room, this.services.assets, theme);
  }

  /** The core areas and the corridor: built when missing or changed, and the areas that no longer exist are dropped. */
  private syncCoreAreas(request: AreaSyncRequest): void {
    const { sim } = this.services;
    const wanted = new Set<string>();
    for (const layout of [...sim.building.core, sim.building.corridor]) {
      wanted.add(layout.id);
      const current = this.areas.get(layout.id);
      if (!current || current.layout !== layout || request.rebuildAll)
        this.areas.set(layout.id, this.build(layout, undefined, request.theme));
    }
    for (const room of sim.rooms.values()) if (room.present) wanted.add(room.id);
    for (const id of [...this.areas.keys()]) if (!wanted.has(id)) this.areas.delete(id);
    this.elevatorDoors = this.areas.get(RECEPTION_ID)?.wallItems.filter((item) => item.kind === 'elevator') ?? [];
  }

  /** The rooms: built again when they appear or change layout or version (name, theme). */
  private syncRooms(request: AreaSyncRequest): void {
    this.occupiedSlots.clear();
    for (const room of this.services.sim.rooms.values()) {
      if (!room.present) continue;
      this.occupiedSlots.add(room.slot);
      const current = this.areas.get(room.id);
      if (!current || current.layout !== room.layout || current.version !== room.version || request.rebuildAll) {
        this.areas.set(room.id, this.build(room.layout, room, request.theme));
      } else current.room = room;
    }
    for (const [id, area] of this.areas) if (area.room && !area.room.present) this.areas.delete(id);
  }
}
