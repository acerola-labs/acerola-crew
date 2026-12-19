// Small helpers shared by the debug API modules.
import type { RoomState } from '../sim/room-state.module';
import type { DebugContext } from './debug.type';

/** Current time (epoch ms). */
export function now(): number {
  return Date.now();
}

/** Re-applies the injected state to the simulation. */
export function reapply(ctx: DebugContext): void {
  ctx.sim.reapply(now());
}

/** The room with this id or name, if any. */
export function findRoom(ctx: DebugContext, idOrName: string): RoomState | undefined {
  return [...ctx.sim.rooms.values()].find((room) => room.id === idOrName || room.info.name === idOrName);
}
