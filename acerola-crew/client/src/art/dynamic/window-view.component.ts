// The view through the office window: sky gradient for the hour, stars and moon at night, the sun's arc, drifting clouds and a city
// skyline whose windows light up after dark.
import type { Rect } from '../api.type';
import { mix } from '../core/color/color.module';
import { clipTo, frac, h32, Pen, roundedRect, type Ctx } from './fill.util';
import type { Clock } from './screen/screen.type';
import { skyAt, wrapHour, type Sky } from './sky.util';

/** Stars and the moon only show while it is at least this night-like. */
const STARS_NIGHT_MIN = 0.3;
/** Clouds disappear when it is at least this night-like. */
const CLOUDS_NIGHT_MAX = 0.8;
/** The city's windows light up from this night amount on. */
const LIT_WINDOWS_NIGHT_MIN = 0.2;
/** The sun is up between these hours (it follows an arc between them). */
const SUNRISE_HOUR = 5.6;
const SUNSET_HOUR = 19;

/** Seven twinkling stars scattered over the upper part of the sky, and the crescent moon. */
function drawStarsAndMoon(pen: Pen, box: Rect, sky: Sky, clock: Clock): void {
  const { x, y, w, h } = box;
  for (let k = 0; k < 7; k++) {
    const hash = h32(clock.seed, k + 101);
    const twinkle = Math.floor(clock.time / 600 + k) % 5 === 0;
    pen.ink(twinkle ? '#8090c0' : '#f2f4ff').rect(x + (hash % w), y + ((hash >>> 8) % Math.max(1, Math.floor(h * 0.55))), 1, 1);
  }
  const moonX = x + Math.floor(w * 0.72);
  pen.ink('#f4efd2').rect(moonX, y + 2, 3, 3);
  pen.ink(sky.top).rect(moonX + 2, y + 2, 1, 1);
  pen.ink('#d9d2ad').rect(moonX, y + 4, 1, 1);
}

/** The sun moving along an arc across the sky between sunrise and sunset, warmer near the horizon. */
function drawSun(pen: Pen, box: Rect, hour: number, sky: Sky): void {
  const { x, y, w, h } = box;
  const progress = (hour - SUNRISE_HOUR) / 13.4;
  const sunX = x + Math.floor(progress * (w - 3));
  const sunY = y + Math.floor((1 - Math.sin(progress * Math.PI)) * (h * 0.55)) + 1;
  const warm = sky.day < 0.7;
  pen.ink(warm ? 'rgba(255,190,120,0.35)' : 'rgba(255,250,210,0.35)').rect(sunX - 1, sunY, 5, 3);
  pen.ink(warm ? '#ffcf86' : '#fff6c8').rect(sunX, sunY, 3, 3);
}

/** One cloud: a row of `width` pixels with a taller middle, cut at the window edges. */
function drawCloud(pen: Pen, box: Rect, cloud: { x: number; y: number; width: number }): void {
  for (let i = 0; i < cloud.width; i++) {
    const columnX = cloud.x + i;
    if (columnX < box.x || columnX >= box.x + box.w) continue;
    pen.rect(columnX, cloud.y + 1, 1, 1);
    if (i > 0 && i < cloud.width - 1) pen.rect(columnX, cloud.y, 1, 1);
  }
}

/** Two clouds sliding slowly across the window (white by day, tinted by the sunset). */
function drawClouds(pen: Pen, box: Rect, sky: Sky, clock: Clock): void {
  const { x, y, w } = box;
  pen.ink(sky.day > 0.5 ? 'rgba(255,255,255,0.9)' : 'rgba(255,214,190,0.75)');
  for (let k = 0; k < 2; k++) {
    const hash = h32(clock.seed, k + 7);
    const span = w + 12;
    const drift = frac(((clock.time / 1000) * (0.35 + k * 0.2)) / span + (hash % 100) / 100);
    drawCloud(pen, box, { x: x - 6 + Math.floor(drift * span), y: y + 2 + k * 3 + ((hash >>> 4) % 2), width: 5 + (hash % 3) });
  }
}

/** One skyline building, already clipped to the window width. */
interface Building {
  left: number;
  /** Full width, before being cut at the window's right edge. */
  width: number;
  /** Width actually drawn. */
  visibleWidth: number;
  height: number;
  far: boolean;
  /** The y of the ground the building stands on. */
  ground: number;
}

/** The two building tones: nearer buildings are darker and bluer than the far ones. */
interface CityTones {
  near: string;
  far: string;
}

/** The k-th building of the skyline, starting at `left`: its size and layer come from the seed. */
function buildingAt(box: Rect, left: number, index: number, seed: number): Building {
  const hash = h32(seed, index + 300);
  const width = 3 + (hash % 4);
  return {
    left,
    width,
    visibleWidth: Math.min(width, box.x + box.w - left),
    height: 3 + ((hash >>> 4) % Math.max(2, Math.floor(box.h * 0.42))),
    far: (hash >>> 9) % 3 === 0,
    ground: box.y + box.h,
  };
}

/** The lit windows of a building at night: a grid of small squares, some on, with the occasional dimmer one. */
function drawLitWindows(pen: Pen, building: Building, clock: Clock): void {
  const roof = building.ground - building.height;
  for (let windowY = roof + 1; windowY < building.ground - 1; windowY += 2) {
    for (let windowX = building.left + 1; windowX < building.left + building.visibleWidth - 1; windowX += 2) {
      if (h32(clock.seed + windowX * 31, windowY) % 3 !== 0) continue;
      pen.ink(Math.floor(clock.time / 3000 + windowX + windowY) % 17 === 0 ? '#c99a40' : '#f7d77a').rect(windowX, windowY, 1, 1);
    }
  }
}

/** The daytime windows of a near building: pale horizontal strips. */
function drawDaylightWindows(pen: Pen, building: Building, wall: string): void {
  pen.ink(mix(wall, '#e6f0fa', 0.35));
  for (let windowY = building.ground - building.height + 1; windowY < building.ground - 1; windowY += 2) {
    pen.rect(building.left + 1, windowY, building.visibleWidth - 2, 1);
  }
}

/** A building plus its windows (lit at night, pale strips by day on the wider near ones). */
function drawBuilding(pen: Pen, building: Building, scene: { tones: CityTones; sky: Sky; clock: Clock }): void {
  const lift = building.far ? 2 : 0;
  pen.ink(building.far ? scene.tones.far : scene.tones.near);
  pen.rect(building.left, building.ground - building.height - lift, building.visibleWidth, building.height + lift);
  if (scene.sky.night > LIT_WINDOWS_NIGHT_MIN) drawLitWindows(pen, building, scene.clock);
  else if (!building.far && building.width > 3) drawDaylightWindows(pen, building, scene.tones.near);
}

/** The skyline: buildings side by side from the left edge to the right one, tinted by the light of the hour. */
function drawCity(pen: Pen, box: Rect, sky: Sky, clock: Clock): void {
  const darkness = Math.max(sky.night, 1 - sky.day) * 0.9;
  const tones: CityTones = { near: mix('#8ea8c6', '#1a2138', darkness), far: mix('#b3c6dc', '#262f4d', darkness) };
  let left = box.x;
  for (let index = 0; left < box.x + box.w; index++) {
    const building = buildingAt(box, left, index, clock.seed);
    drawBuilding(pen, building, { tones, sky, clock });
    left += building.width;
  }
}

/** Paints the view through the window for local `hour` (0..24, fractional) at wall-clock `time`; `seed` varies the scenery. */
// quality-allow: the five parameters mirror the drawWindowView member of the Art interface in api.type.ts
export function drawWindowView(ctx: Ctx, area: Rect, hour: number, time: number, seed: number): void {
  const box = roundedRect(area);
  const { x, y, w, h } = box;
  if (w <= 0 || h <= 0) return;
  clipTo(x, y, w, h);
  const pen = new Pen(ctx);
  const clock: Clock = { time, seed: seed >>> 0 };
  const sky = skyAt(hour);
  for (let i = 0; i < h; i++) pen.ink(mix(sky.top, sky.bottom, i / Math.max(1, h - 1))).rect(x, y + i, w, 1);
  if (sky.night > STARS_NIGHT_MIN) drawStarsAndMoon(pen, box, sky, clock);
  const wrappedHour = wrapHour(hour);
  if (wrappedHour > SUNRISE_HOUR && wrappedHour < SUNSET_HOUR) drawSun(pen, box, wrappedHour, sky);
  if (sky.night < CLOUDS_NIGHT_MAX) drawClouds(pen, box, sky, clock);
  drawCity(pen, box, sky, clock);
}
