// The cartoon program of the TV: sky, sun, drifting clouds and a pink critter hopping along, chased by a yellow one.
import type { Rect } from '../../api.type';
import { frac, type Pen } from '../fill.util';

/** Sky, grass strip, sun and the two drifting clouds. */
function drawCartoonScenery(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  pen.ink('#7fd3ff').rect(x, y, w, h);
  pen.ink('#9fe0ff').rect(x, y, w, Math.floor(h / 3));
  const grassHeight = Math.max(2, Math.floor(h / 4));
  pen.ink('#6cc04a').rect(x, y + h - grassHeight, w, grassHeight);
  pen.ink('#8ee070').rect(x, y + h - grassHeight, w, 1);
  pen.ink('#ffd84d').rect(x + w - 4, y + 1, 3, 3);
  pen.ink('#fff2a8').rect(x + w - 3, y + 2, 1, 1);
  pen.ink('#ffffff');
  for (let i = 0; i < 2; i++) {
    const cloudX = x + w - 1 - Math.floor(frac(time / (9000 + i * 4000) + i * 0.5 + (seed % 5) * 0.1) * (w + 8));
    const cloudY = y + 1 + i * 3;
    pen.rect(cloudX, cloudY + 1, 5, 2);
    pen.rect(cloudX + 1, cloudY, 3, 1);
  }
}

/** The pink critter hops along the ground and the smaller yellow one runs behind it. */
function drawCartoonCritters(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  const grassHeight = Math.max(2, Math.floor(h / 4));
  const run = frac(time / 5200 + (seed % 11) * 0.09);
  const ground = y + h - grassHeight;
  const hop = Math.abs(Math.sin((time / 260) % Math.PI)) * Math.max(2, h / 3);
  const pinkX = x + Math.floor(run * (w + 6)) - 3;
  const pinkY = ground - 4 - Math.round(hop);
  pen.ink('#ff7ab8').rect(pinkX, pinkY, 4, 4);
  pen.ink('#2b2236');
  pen.rect(pinkX + 1, pinkY + 1, 1, 1);
  pen.rect(pinkX + 3, pinkY + 1, 1, 1);
  pen.ink('#d84a8a').rect(pinkX + 1, pinkY + 3, 2, 1);
  const yellowX = pinkX - 7;
  const yellowY = ground - 3 - Math.round(Math.abs(Math.sin((time / 260 + 1.2) % Math.PI)) * Math.max(1, h / 4));
  pen.ink('#ffd84d').rect(yellowX, yellowY, 3, 3);
  pen.ink('#2b2236').rect(yellowX + 2, yellowY + 1, 1, 1);
}

/** Cartoon: sky, sun, passing clouds and a pink critter hopping, chased by a yellow one. */
export function drawCartoon(pen: Pen, box: Rect, time: number, seed: number): void {
  drawCartoonScenery(pen, box, time, seed);
  drawCartoonCritters(pen, box, time, seed);
}
