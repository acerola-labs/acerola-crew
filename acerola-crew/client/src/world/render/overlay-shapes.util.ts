// Small canvas shapes shared by the overlay painters.
import { CODEX_CHIP_BG } from './overlay-style.data';

/** A rectangle in screen px. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A circle: center and radius. */
export interface Disc {
  x: number;
  y: number;
  r: number;
}

/** The part of an account the dots need. */
export interface DotAccount {
  color: string;
  provider?: string;
}

/** Stepped octagon (a square with cut corners, like a rounded pixel). */
export function steppedRect(ctx: CanvasRenderingContext2D, box: Box, step: number): void {
  const { x, y, w, h } = box;
  ctx.beginPath();
  ctx.moveTo(x + step, y);
  ctx.lineTo(x + w - step, y);
  ctx.lineTo(x + w, y + step);
  ctx.lineTo(x + w, y + h - step);
  ctx.lineTo(x + w - step, y + h);
  ctx.lineTo(x + step, y + h);
  ctx.lineTo(x, y + h - step);
  ctx.lineTo(x, y + step);
  ctx.closePath();
}

/** Path of a full circle. */
export function circlePath(ctx: CanvasRenderingContext2D, disc: Disc): void {
  ctx.arc(disc.x, disc.y, disc.r, 0, Math.PI * 2);
}

/** Dot of an account (sign and room pills): solid on Claude Code; hollow (ring in the account color) on Codex, like the panel chip. */
export function accountDot(ctx: CanvasRenderingContext2D, disc: Disc, account: DotAccount): void {
  ctx.beginPath();
  circlePath(ctx, disc);
  if (account.provider !== 'codex') {
    ctx.fillStyle = account.color;
    ctx.fill();
    return;
  }
  ctx.fillStyle = CODEX_CHIP_BG;
  ctx.fill();
  ctx.lineWidth = Math.max(1.2, disc.r * 0.55);
  ctx.strokeStyle = account.color;
  ctx.beginPath();
  circlePath(ctx, { x: disc.x, y: disc.y, r: disc.r - ctx.lineWidth / 2 });
  ctx.stroke();
}
