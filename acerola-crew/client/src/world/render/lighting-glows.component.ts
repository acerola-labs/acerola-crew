// Per-frame additive glows: monitors, TV, vending machines, street-lamp bulbs, car lights and fireflies.
import type { ArtModule, FurnitureKind } from '../../art/api.type';
import type { Ambient } from './daylight.module';
import type { FireflyField } from './lighting-fireflies.component';
import { drawSunbeams } from './lighting-sunbeams.component';
import type { LightScene, View } from './lighting-types.type';
import { glowSprite } from './props.component';
import { furnitureSprites, type AreaVis, type FurnVis } from './scene.component';

/** Night level above which the lamps, TVs and street lights glow. */
const NIGHT_GLOW_FROM = 0.2;
/** Night level above which the fireflies come out. */
const FIREFLY_NIGHT_FROM = 0.6;
/** Margin (px) around the view inside which an area is still worth drawing. */
const AREA_MARGIN = 40;

/** Everything one glow pass reads. */
export interface GlowInput {
  ctx: CanvasRenderingContext2D;
  art: ArtModule;
  ambient: Ambient;
  scene: LightScene;
  view: View;
  now: number;
  reducedMotion: boolean;
  fireflies: FireflyField;
}

/** The glow pass input plus the two shared glow sprites. */
interface GlowEnv extends GlowInput {
  night: number;
  cool: HTMLCanvasElement;
  warm: HTMLCanvasElement;
}

/** One furniture piece to glow, with the strength (0..1) of its area. */
interface GlowTarget {
  area: AreaVis;
  furniture: FurnVis;
  strength: number;
}

type FurnitureGlow = (env: GlowEnv, target: GlowTarget) => void;

/** Whether the point is inside the view grown by `margin`. */
function inView(view: View, x: number, y: number, margin: number): boolean {
  return x > view.x0 - margin && x < view.x1 + margin && y > view.y0 - margin && y < view.y1 + margin;
}

/** Center of a floor lamp's bulb (the art's rects.glow, or a guess from the height). */
function lampHead(art: ArtModule, furniture: FurnVis): { x: number; y: number } {
  const sprite = furnitureSprites(art, furniture)?.base;
  const glow = sprite?.rects?.glow;
  if (sprite && glow) return { x: furniture.ax - sprite.ax + glow.x + glow.w / 2, y: furniture.ay - sprite.ay + glow.y + glow.h / 2 };
  return { x: furniture.ax, y: furniture.ay - 33 };
}

/** Whoever works at night has the face lit by the screen. */
function deskGlow(env: GlowEnv, target: GlowTarget): void {
  const mode = env.scene.deskScreen(target.furniture, target.area);
  if (mode === 'off') return;
  env.ctx.globalAlpha = (mode === 'idle' ? 0.2 : 0.35) * target.strength;
  env.ctx.drawImage(env.cool, Math.round(target.furniture.ax - 24), Math.round(target.furniture.ay - 34));
}

/** Lit bulb (the halo on the floor is in the light map). */
function floorLampGlow(env: GlowEnv, target: GlowTarget): void {
  const room = target.area.room;
  if (env.night <= NIGHT_GLOW_FROM || (room && !room.lightOn)) return;
  const head = lampHead(env.art, target.furniture);
  env.ctx.globalAlpha = 0.5 * env.night;
  env.ctx.drawImage(env.warm, Math.round(head.x - 16), Math.round(head.y - 16), 32, 32);
}

/** Vending machines and arcade cabinets glow cool. */
function machineGlow(env: GlowEnv, target: GlowTarget): void {
  env.ctx.globalAlpha = 0.25 * target.strength;
  env.ctx.drawImage(env.cool, Math.round(target.furniture.ax - 24), Math.round(target.furniture.ay - 36));
}

const FURNITURE_GLOWS: Partial<Record<FurnitureKind, FurnitureGlow>> = {
  desk: deskGlow,
  desk_back: deskGlow,
  floor_lamp: floorLampGlow,
  vending_machine: machineGlow,
  arcade: machineGlow,
};

/** Wall TVs that are on: bluish light in front of the screen. */
function drawWallTvGlows(env: GlowEnv, area: AreaVis): void {
  for (const item of area.wallItems) {
    if (item.kind !== 'tv' || !inView(env.view, item.cx, item.baseY, 60)) continue;
    env.ctx.globalAlpha = 0.3 * env.night;
    env.ctx.drawImage(env.cool, Math.round(item.cx - 28), Math.round(item.baseY - 30), 56, 56);
  }
}

/** Glows of one area: its furniture and, at night, its wall TVs. */
function drawAreaGlows(env: GlowEnv, area: AreaVis): void {
  const { view } = env;
  const pixels = area.px;
  if (
    pixels.x > view.x1 + AREA_MARGIN ||
    pixels.x + pixels.w < view.x0 - AREA_MARGIN ||
    pixels.y > view.y1 + AREA_MARGIN ||
    pixels.y + pixels.h < view.y0 - AREA_MARGIN
  )
    return;
  const dark = area.room ? 1 - area.room.light(env.now) : 0;
  const strength = Math.max(env.night, dark);
  if (strength < NIGHT_GLOW_FROM) return;
  for (const furniture of area.furniture) {
    if (!inView(view, furniture.ax, furniture.ay, AREA_MARGIN)) continue;
    FURNITURE_GLOWS[furniture.kind]?.(env, { area, furniture, strength });
  }
  if (env.night > NIGHT_GLOW_FROM) drawWallTvGlows(env, area);
}

/** Street-lamp bulbs on. */
function drawStreetLampBulbs(env: GlowEnv): void {
  for (const prop of env.scene.exterior.props) {
    if (prop.kind !== 'lamp' || !inView(env.view, prop.x, prop.y, 64)) continue;
    env.ctx.globalAlpha = 0.6 * env.night;
    env.ctx.drawImage(env.warm, Math.round(prop.x - 14), Math.round(prop.y - 43), 28, 28);
  }
}

/** Headlights (yellowish beam ahead) and red tail lights of the cars. */
function drawHeadlights(env: GlowEnv): void {
  const { ctx, scene, view } = env;
  if (!scene.cars.length) return;
  const beam = glowSprite('#fff1c4', 64);
  const tail = glowSprite('#ff4a3a', 16);
  for (const car of scene.cars) {
    if (car.x < view.x0 - 80 || car.x > view.x1 + 80 || car.y < view.y0 - 30 || car.y > view.y1 + 30) continue;
    const front = car.x + car.dir * 16;
    ctx.globalAlpha = 0.55 * env.night;
    ctx.drawImage(beam, Math.round(front + (car.dir > 0 ? 0 : -46)), Math.round(car.y - 15), 46, 16);
    ctx.globalAlpha = 0.8 * env.night;
    ctx.drawImage(tail, Math.round(car.x - car.dir * 16 - 4), Math.round(car.y - 11), 8, 8);
  }
}

/** The night-only part of the pass: street bulbs, car lights and fireflies. */
function drawNightGlows(env: GlowEnv): void {
  drawStreetLampBulbs(env);
  drawHeadlights(env);
  if (env.night > FIREFLY_NIGHT_FROM && !env.reducedMotion)
    env.fireflies.draw(env.ctx, env.scene, env.view, { now: env.now, strength: (env.night - FIREFLY_NIGHT_FROM) / 0.4 });
}

/** Additive glows: monitors, TV, machines, street-lamp bulbs, headlights and fireflies. */
export function drawGlows(input: GlowInput): void {
  const { ctx } = input;
  const env: GlowEnv = { ...input, night: input.ambient.night, cool: glowSprite('#7fb8ff', 48), warm: glowSprite('#ffcf7a', 64) };
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const area of input.scene.areas.values()) drawAreaGlows(env, area);
  drawSunbeams(input);
  if (env.night > NIGHT_GLOW_FROM) drawNightGlows(env);
  ctx.restore();
}
