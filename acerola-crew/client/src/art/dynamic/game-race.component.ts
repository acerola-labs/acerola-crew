// The racing game: split screen, each half with a road of running lane dashes, grass edges, passing trees and one player's car.
import type { Rect } from '../api.type';
import type { Pen } from './fill.util';
import type { Clock } from './screen/screen.type';

const CAR_COLORS = ['#e8454a', '#3d7ce0'];

/** One player's half of the split screen: its index, top edge and height. */
interface RaceLane {
  index: number;
  top: number;
  height: number;
  /** The y of the dashed center line. */
  middle: number;
}

/** Road with grass edges, running lane dashes and a tree passing along the top edge. */
function drawRoad(pen: Pen, box: Rect, lane: RaceLane, clock: Clock): void {
  const { x, w } = box;
  pen.ink('#6a7280').rect(x, lane.top, w, lane.height);
  pen.ink('#4caf50');
  pen.rect(x, lane.top, w, 1);
  pen.rect(x, lane.top + lane.height - 1, w, 1);
  const speed = 0.045 + lane.index * 0.006;
  const dashOffset = Math.floor(clock.time * speed + (clock.seed % 13)) % 6;
  pen.ink('#f4f4f0');
  for (let dashX = -dashOffset; dashX < w; dashX += 6) pen.rect(x + dashX, lane.middle, 3, 1);
  const tree = Math.floor(clock.time * speed * 0.8 + lane.index * 9) % (w + 6);
  pen.ink('#2e7d32').rect(x + w - tree, lane.top, 2, 1);
}

/** A player's car: the lead changes slowly, the car bobs, and the wheels stay inside the lane. */
function drawCar(pen: Pen, box: Rect, lane: RaceLane, clock: Clock): void {
  const { x, w } = box;
  const lead = Math.sin(clock.time / 2300 + (clock.seed % 9) + lane.index * Math.PI);
  const carX = x + Math.floor(w * 0.3) + Math.round(lead * Math.max(1, w / 8));
  const bobbing = Math.floor(clock.time / 130 + lane.index) % 2 === 0 ? 0 : lane.height >= 6 ? 1 : 0;
  const carY = lane.middle - 1 + bobbing;
  const wheelY = carY + 2 <= lane.top + lane.height - 2 ? carY + 2 : carY + 1;
  pen.ink(CAR_COLORS[lane.index]).rect(carX, carY, 4, 2);
  pen.ink('#cfe6ff').rect(carX + 2, carY, 1, 1);
  pen.ink('#1d2029');
  pen.rect(carX, wheelY, 1, 1);
  pen.rect(carX + 3, wheelY, 1, 1);
}

/** Split-screen race: two roads (one per player) separated by a dark line. */
export function drawRace(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  const half = Math.floor(h / 2);
  for (let i = 0; i < 2; i++) {
    const top = y + i * (h - half);
    const height = i === 0 ? half : h - half;
    const lane: RaceLane = { index: i, top, height, middle: top + Math.floor(height / 2) };
    drawRoad(pen, box, lane, { time, seed });
    drawCar(pen, box, lane, { time, seed });
  }
  pen.ink('#11141c').rect(x, y + half - (h % 2 === 0 ? 1 : 0), w, 1);
}
