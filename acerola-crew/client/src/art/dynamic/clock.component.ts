// The wall clock: hour, minute and second hands drawn pixel by pixel from the center.
import type { Rect } from '../api.type';
import { clipTo, Pen, type Ctx } from './fill.util';

/** One clock hand: angle in radians (0 = 12 o'clock), length in pixels and color. */
interface Hand {
  angle: number;
  length: number;
  color: string;
}

/** Paints a hand as the pixels along its ray from `center`, skipping repeated pixels. */
function drawHand(pen: Pen, center: { x: number; y: number }, hand: Hand): void {
  const direction = hand.angle - Math.PI / 2;
  const steps = Math.ceil(hand.length * 2);
  let lastX = -999;
  let lastY = -999;
  pen.ink(hand.color);
  for (let i = 1; i <= steps; i++) {
    const distance = (hand.length * i) / steps;
    const pixelX = Math.floor(center.x + Math.cos(direction) * distance);
    const pixelY = Math.floor(center.y + Math.sin(direction) * distance);
    if (pixelX === lastX && pixelY === lastY) continue;
    pen.rect(pixelX, pixelY, 1, 1);
    lastX = pixelX;
    lastY = pixelY;
  }
}

/** Paints the clock hands inside `area` for the given date: hour and minute hands, a thin red second hand and the center dot. */
export function drawClock(ctx: Ctx, area: Rect, date: Date): void {
  clipTo(Math.round(area.x), Math.round(area.y), Math.round(area.w), Math.round(area.h));
  const pen = new Pen(ctx);
  const center = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
  const seconds = date.getSeconds();
  const minutes = date.getMinutes() + seconds / 60;
  const hours = (date.getHours() % 12) + minutes / 60;
  const size = Math.min(area.w, area.h);
  drawHand(pen, center, { angle: (hours / 12) * Math.PI * 2, length: size * 0.26, color: '#2b2f3b' });
  drawHand(pen, center, { angle: (minutes / 60) * Math.PI * 2, length: size * 0.4, color: '#3a3f4b' });
  drawHand(pen, center, { angle: (seconds / 60) * Math.PI * 2, length: size * 0.38, color: 'rgba(224,90,90,0.85)' });
  pen.ink('#e05a5a').rect(Math.floor(center.x), Math.floor(center.y), 1, 1);
}
