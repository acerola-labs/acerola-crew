// Outings that are about food and drink: coffee, water, the bathroom and the snack machine.
import { between } from './sim-math.util';
import { goUse, release, visitSpot } from './sim-outing-kit.module';
import type { OutingContext, OutingResult } from './sim-outing.type';
import { pushLeave, reserveTemp } from './sim-temp.module';
import type { SpotDef } from '../layout/types.type';

/** Chance the coffee break continues in a cafe seat. */
const COFFEE_SEAT_CHANCE = 0.45;
/** Chance of carrying a glass of water back to the desk. */
const WATER_CARRY_CHANCE = 0.4;
/** Chance of using the snack machine instead of the pantry fridge. */
const SNACK_MACHINE_CHANCE = 0.6;
/** Durations (ms) of the activities; ranges are drawn with `between`. */
const COFFEE_USE_MS = 1900;
const COFFEE_DRINK_MS = 2600;
const COFFEE_SIT_MS = { min: 6000, max: 15000 };
const WATER_USE_MS = 1000;
const WATER_DRINK_MS = 2500;
const STALL_MS = { min: 5000, max: 12000 };
const SINK_MS = 2200;
const SNACK_USE_MS = 1600;
const SNACK_AFTER_MS = 900;

/** Picks the nearest free coffee machine; may continue in a cafe seat. */
export function planCoffee(ctx: OutingContext): OutingResult {
  const { sim, character, rng } = ctx;
  const machine = sim.spots.findFree('coffee', { near: { tx: character.tx, ty: character.ty }, by: character.id, rng });
  const visited = visitSpot(ctx, machine, () => [
    { t: 'act', pose: 'use', ms: COFFEE_USE_MS, machine: machine!.furnitureId, icon: 'coffee' },
    { t: 'act', pose: 'drink', held: 'coffee', ms: COFFEE_DRINK_MS },
  ]);
  if (!visited) return false;
  if (rng() < COFFEE_SEAT_CHANCE) {
    const seat = sim.spots.findFree('cafe_seat', { by: character.id, rng, near: { tx: machine!.tx, ty: machine!.ty } });
    if (seat && reserveTemp(sim, character, seat)) {
      ctx.steps.push(
        { t: 'go', tx: seat.tx, ty: seat.ty, held: 'coffee' },
        { t: 'enter', spot: seat.id },
        { t: 'act', pose: 'sit', held: 'coffee', ms: between(rng, COFFEE_SIT_MS.min, COFFEE_SIT_MS.max) },
        { t: 'exit' },
      );
      release(ctx, seat);
    }
  }
  return 'coffee';
}

/** A glass of water at the cooler; sometimes carried back. */
export function planWater(ctx: OutingContext): OutingResult {
  const { sim, character, rng } = ctx;
  const cooler = sim.spots.findFree('water', { near: { tx: character.tx, ty: character.ty }, by: character.id, rng });
  const visited = visitSpot(ctx, cooler, () => [
    { t: 'act', pose: 'use', ms: WATER_USE_MS },
    { t: 'act', pose: 'drink', held: 'water', ms: WATER_DRINK_MS },
  ]);
  if (!visited) return false;
  return rng() < WATER_CARRY_CHANCE ? 'water' : 'none';
}

/** The bathroom: a stall, then the sink when one is free. */
export function planBathroom(ctx: OutingContext): OutingResult {
  const { sim, character, rng } = ctx;
  const stall = sim.spots.findFree('stall', { by: character.id, rng });
  if (!stall || !reserveTemp(sim, character, stall)) return false;
  pushLeave(character, ctx.steps);
  ctx.steps.push(
    { t: 'go', tx: stall.tx, ty: stall.ty },
    { t: 'stall', spot: stall.id, ms: between(rng, STALL_MS.min, STALL_MS.max), phase: 0 },
  );
  release(ctx, stall);
  const sink = sim.spots.findFree('sink', { near: { tx: stall.tx, ty: stall.ty }, by: character.id });
  washHands(ctx, sink);
  return 'none';
}

/** Washes the hands at the sink right after leaving the stall (the character is already standing, so no leave step). */
function washHands(ctx: OutingContext, sink: SpotDef | null): void {
  if (!sink || !reserveTemp(ctx.sim, ctx.character, sink)) return;
  goUse(ctx, sink);
  ctx.steps.push({ t: 'act', pose: 'use', ms: SINK_MS });
  release(ctx, sink);
}

/** Snack machine or the pantry fridge. */
export function planSnack(ctx: OutingContext): OutingResult {
  const { sim, character, rng } = ctx;
  const spot =
    sim.spots.findFree(rng() < SNACK_MACHINE_CHANCE ? 'snack' : 'fridge', { by: character.id, rng }) ??
    sim.spots.findFree('snack', { by: character.id, rng });
  const visited = visitSpot(ctx, spot, () => [
    { t: 'act', pose: 'use', ms: SNACK_USE_MS },
    { t: 'act', pose: 'stand', ms: SNACK_AFTER_MS },
  ]);
  return visited ? 'none' : false;
}
