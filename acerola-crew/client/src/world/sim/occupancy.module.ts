// Who is in a room: the occupant count, the physical count and the validity of the switch claim.
import { inRect } from '../layout/geometry.util';
import type { Character } from './character.module';
import type { RoomState } from './room-state.module';
import type { Sim } from './sim.module';

/** Characters associated with the room (not leaving) plus anyone physically inside it. */
export function occupants(sim: Sim, room: RoomState, except?: string): number {
  let count = 0;
  for (const other of sim.chars.values()) {
    if (other.gone || other.id === except) continue;
    if ((other.roomId === room.id && !other.leaving) || inRect(room.layout.rect, other.tx, other.ty)) count++;
  }
  return count;
}

/** How many are physically inside the room rectangle. */
export function physicallyInside(sim: Sim, room: RoomState, except?: string): number {
  let count = 0;
  for (const other of sim.chars.values()) if (!other.gone && other.id !== except && inRect(room.layout.rect, other.tx, other.ty)) count++;
  return count;
}

/** Does somebody alive still hold the room's light switch claim? A claim whose owner is gone is dropped. */
export function switchClaimValid(sim: Sim, room: RoomState): boolean {
  if (!room.switchClaim) return false;
  const claimant = sim.chars.get(room.switchClaim);
  if (!claimant || claimant.gone) {
    room.switchClaim = null;
    return false;
  }
  return true;
}

/** Releases the room's switch claim when it still belongs to the character. */
export function releaseClaim(room: RoomState, character: Character): void {
  if (room.switchClaim === character.id) room.switchClaim = null;
}
