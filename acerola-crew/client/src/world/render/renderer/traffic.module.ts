import { TILE } from '../../../art/api.type';
import type { ExteriorLayout } from '../../layout/exterior.module';
import { carSprite } from '../props/props.component';
import type { Car } from './entity/entity.type';

/** Cars start and end this far outside the drawn area (px). */
const OFFSCREEN_MARGIN = 40;
/** Cars that left the drawn area by this much are removed (px). */
const REMOVAL_MARGIN = 10;
/** Time between cars: at least this long, plus a random part (ms). */
const CAR_GAP = { min: 4000, spread: 9000 } as const;
/** Car speed: at least this fast, plus a random part (px/s). */
const CAR_SPEED = { min: 38, spread: 30 } as const;
/** Number of car sprites to choose from. */
const CAR_VARIANTS = 6;
/** The longest step a car moves in one frame (s), so a long pause does not throw them across the map. */
const MAX_STEP_SECONDS = 0.1;

/** The cars driving on the street: spawning, moving and removing them. */
export class Traffic {
  cars: Car[] = [];
  private nextCarAt = 0;

  /** Moves the cars and lets a new one in from time to time. */
  update(request: { exterior: ExteriorLayout; now: number; dt: number }): void {
    const { exterior, now } = request;
    const bounds = exterior.bounds;
    const entryX = bounds.x * TILE - OFFSCREEN_MARGIN;
    const exitX = (bounds.x + bounds.w) * TILE + OFFSCREEN_MARGIN;
    if (now >= this.nextCarAt) this.spawn(exterior, { now, entryX, exitX });
    for (const car of this.cars) car.x += car.dir * car.speed * Math.min(request.dt, MAX_STEP_SECONDS);
    if (this.cars.length) this.cars = this.cars.filter((car) => car.x >= entryX - REMOVAL_MARGIN && car.x <= exitX + REMOVAL_MARGIN);
  }

  /** Draws one car. */
  draw(ctx: CanvasRenderingContext2D, car: Car): void {
    const sprite = carSprite(car.variant, car.dir < 0);
    ctx.drawImage(sprite.canvas, Math.round(car.x - sprite.ax), Math.round(car.y - sprite.ay));
  }

  /** Schedules the next car and puts a new one in a random lane (the order of the random draws is part of the behaviour). */
  private spawn(exterior: ExteriorLayout, request: { now: number; entryX: number; exitX: number }): void {
    this.nextCarAt = request.now + CAR_GAP.min + Math.random() * CAR_GAP.spread;
    const lane = exterior.lanes[Math.floor(Math.random() * exterior.lanes.length)];
    if (!lane) return;
    this.cars.push({
      x: lane.dir > 0 ? request.entryX : request.exitX,
      y: lane.y,
      dir: lane.dir,
      speed: CAR_SPEED.min + Math.random() * CAR_SPEED.spread,
      variant: Math.floor(Math.random() * CAR_VARIANTS),
    });
  }
}
