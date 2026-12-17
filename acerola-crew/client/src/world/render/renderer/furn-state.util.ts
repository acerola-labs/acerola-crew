import type { FurnitureKind } from '../../../art/api.type';
import type { Sim } from '../../sim/sim.module';
import type { FurnVis } from '../scene/scene.component';

/** Which sprite state (0 or 1) a piece of furniture is in right now, for the kinds whose sprite changes. */
const STATE_OF_KIND: Partial<Record<FurnitureKind, (sim: Sim, furn: FurnVis, now: number) => number>> = {
  coffee_machine: (sim, furn, now) => ((sim.machineUntil.get(furn.id) ?? 0) > now ? 1 : 0),
  toilet_stall: (sim, furn) => (sim.stallBusy.has(furn.id) ? 1 : 0),
};

/** Whether the sprite of a furniture kind depends on its state (the furniture layer must be repainted when that state changes). */
export function hasDynamicSprite(kind: FurnitureKind): boolean {
  return STATE_OF_KIND[kind] !== undefined;
}

/** Sprite state of a piece of furniture: a coffee machine brewing, a toilet stall occupied; 0 for the rest. */
export function furnState(sim: Sim, furn: FurnVis, now: number): number {
  return STATE_OF_KIND[furn.kind]?.(sim, furn, now) ?? 0;
}
