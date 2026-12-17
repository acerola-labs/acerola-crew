import type { FurnitureKind, ScreenMode, Sprite } from '../../../../art/api.type';
import type { AreaVis, FurnVis } from '../../scene/scene.component';
import { deskScreenMode } from '../desk-screen.util';
import type { FrameState } from '../frame.type';
import { safeDraw } from '../safe-draw.util';
import type { WorldServices } from '../world-services.type';

/** A furniture sprite already placed in the world: where its top-left corner is, and what it needs to animate. */
export interface PlacedFurniture {
  furn: FurnVis;
  area: AreaVis;
  sprite: Sprite;
  /** Top-left corner of the sprite (world px). */
  dx: number;
  dy: number;
  /** Sprite state of the furniture right now. */
  state: number;
}

/** Number of steam wisps over a brewing coffee machine. */
const STEAM_WISPS = 3;
/** Wisp cycle length (ms). */
const STEAM_PERIOD_MS = 900;
/** How far the steam rises (px). */
const STEAM_RISE = 9;

/** Steam rising over a coffee machine that is brewing. */
export function drawSteam(frame: FrameState, steam: { x: number; y: number; seed: number }): void {
  const { ctx, now } = frame;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < STEAM_WISPS; i++) {
    const phase = (((now / STEAM_PERIOD_MS + i / 3 + (steam.seed % 7) / 7) % 1) + 1) % 1;
    ctx.globalAlpha = 0.75 * (1 - phase);
    const wispX = Math.round(steam.x - 1 + Math.sin(phase * 6 + i * 2) * 1.5 + (i - 1));
    const wispY = Math.round(steam.y - phase * STEAM_RISE);
    ctx.fillRect(wispX, wispY, 1, 2);
  }
  ctx.globalAlpha = 1;
}

/** Draws a screen into the `screen` region of a placed sprite. */
function drawScreenOn(
  services: WorldServices,
  frame: FrameState,
  request: { placed: PlacedFurniture; mode: ScreenMode; seed: number },
): void {
  const { placed, mode, seed } = request;
  const region = placed.sprite.rects?.screen;
  if (!region) return;
  const rect = { x: placed.dx + region.x, y: placed.dy + region.y, w: region.w, h: region.h };
  safeDraw(() => services.art.drawScreen(frame.ctx, rect, mode, frame.now, seed));
}

/** The monitor of a desk shows what its owner is doing. */
function animateDesk(services: WorldServices, frame: FrameState, placed: PlacedFurniture): void {
  if (!placed.sprite.rects?.screen) return;
  const mode = deskScreenMode(services.sim, placed.furn, placed.area);
  drawScreenOn(services, frame, { placed, mode, seed: placed.furn.seed });
}

/** Steam over the coffee machine while it brews. */
function animateCoffeeMachine(_services: WorldServices, frame: FrameState, placed: PlacedFurniture): void {
  if (placed.state === 1) drawSteam(frame, { x: placed.furn.ax, y: placed.dy + 2, seed: placed.furn.seed });
}

/** In an arcade duel both machines show the match. */
function animateArcade(services: WorldServices, frame: FrameState, placed: PlacedFurniture): void {
  if (!placed.sprite.rects?.screen) return;
  const seed = services.sim.social.arcadeSeed();
  if (seed !== null) drawScreenOn(services, frame, { placed, mode: 'game', seed });
}

/** The moving parts of each furniture kind that has any (what is drawn over the sprite, frame by frame). */
const ANIMATIONS: Partial<Record<FurnitureKind, (services: WorldServices, frame: FrameState, placed: PlacedFurniture) => void>> = {
  desk: animateDesk,
  coffee_machine: animateCoffeeMachine,
  arcade: animateArcade,
};

/** Draws the animated parts of a furniture piece over its sprite. */
export function animateFurniture(services: WorldServices, frame: FrameState, placed: PlacedFurniture): void {
  ANIMATIONS[placed.furn.kind]?.(services, frame, placed);
}
