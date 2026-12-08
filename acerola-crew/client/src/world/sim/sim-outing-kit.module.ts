// Building blocks of the outing planners: walking to a spot, reserving it, using it and giving it back.
import type { SpotDef } from '../layout/types.type';
import { pushLeave, reserveTemp, type CarriedItem } from './sim-temp.module';
import type { OutingContext } from './sim-outing.type';
import type { Step } from './steps.type';

/** Walks to the approach tile of a spot and faces it. */
export function goUse(ctx: OutingContext, spot: SpotDef, held: CarriedItem = 'none'): void {
  ctx.steps.push({ t: 'go', tx: spot.tx, ty: spot.ty, fx: spot.x, fy: spot.y, dir: spot.dir, held });
}

/** Gives the spot back (as a step, when the outing reaches that point). */
export function release(ctx: OutingContext, spot: SpotDef): void {
  ctx.steps.push({ t: 'do', fn: () => ctx.sim.spots.release(spot.id, ctx.character.id) });
}

/** Reserves the spot, leaves the seat, walks to the spot, runs `actions`, and gives the spot back; false when it was taken. */
export function visitSpot(ctx: OutingContext, spot: SpotDef | null, actions: () => Step[]): boolean {
  if (!spot || !reserveTemp(ctx.sim, ctx.character, spot)) return false;
  pushLeave(ctx.character, ctx.steps);
  goUse(ctx, spot);
  ctx.steps.push(...actions());
  release(ctx, spot);
  return true;
}

/** Reserves a seat, leaves the desk, sits on it, runs `actions`, stands up and gives the seat back. */
export function visitSeat(ctx: OutingContext, seat: SpotDef | null, actions: () => Step[]): boolean {
  if (!seat || !reserveTemp(ctx.sim, ctx.character, seat)) return false;
  pushLeave(ctx.character, ctx.steps);
  ctx.steps.push({ t: 'go', tx: seat.tx, ty: seat.ty }, { t: 'enter', spot: seat.id }, ...actions(), { t: 'exit' });
  release(ctx, seat);
  return true;
}
