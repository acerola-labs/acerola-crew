// Sunbeams coming in through the north-wall windows (the Brazilian sun passes to the north): light strips on
// the floor, short at noon and long and orange early in the morning and late in the afternoon; in the
// morning they lean west, in the afternoon east.
import { TILE, type ArtModule } from '../../art/api.type';
import { CORRIDOR_H, CORRIDOR_Y } from '../constants.data';
import { mixRgb, sunbeamAt, type Ambient } from './daylight.module';
import { beamSprite } from './lighting-sprites.component';
import type { Box, LightScene, View } from './lighting-types.type';
import { wallItemOrigin, wallSprites, type WallVis } from './scene.component';

/** Sun color at noon and at the horizon (blended by how warm the light is). */
const SUN_NOON: readonly [number, number, number] = [255, 226, 160];
const SUN_HORIZON: readonly [number, number, number] = [255, 150, 64];

/** Everything one sunbeam pass reads. */
export interface SunbeamInput {
  ctx: CanvasRenderingContext2D;
  art: ArtModule;
  ambient: Ambient;
  scene: LightScene;
  view: View;
}

/** The sun at the current hour plus its beam sprite. */
interface Sun {
  alpha: number;
  skew: number;
  len: number;
  image: HTMLCanvasElement;
}

/** Glass rectangle of a window (world px; only x and width matter). */
function windowGlass(art: ArtModule, window: WallVis): { x: number; w: number } | null {
  const sprites = wallSprites(art, 'window', window.variant, 0, window.seed);
  if (!sprites) return null;
  const origin = wallItemOrigin(window, sprites.base);
  const glass = sprites.base.rects?.glass;
  return glass ? { x: origin.x + glass.x, w: glass.w } : { x: origin.x + 3, w: sprites.base.canvas.width - 6 };
}

/** Strips of the windows `windows`, clipped to the floor `clip` (light does not cross walls). */
function drawStrips(input: SunbeamInput, sun: Sun, windows: readonly WallVis[], clip: Box): void {
  const { ctx, view } = input;
  if (clip.x > view.x1 || clip.x + clip.w < view.x0 || clip.y > view.y1 || clip.y + clip.h < view.y0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, clip.h);
  ctx.clip();
  ctx.globalAlpha = sun.alpha;
  for (const window of windows) {
    const glass = windowGlass(input.art, window);
    if (!glass) continue;
    // parallelogram: starts at the wall base and slides in x as it goes down
    ctx.save();
    ctx.transform(1, 0, sun.skew, 1, glass.x - sun.skew * window.baseY, 0);
    ctx.drawImage(sun.image, 0, window.baseY, glass.w, sun.len);
    ctx.restore();
  }
  ctx.restore();
}

/** Beams of the rooms and shared areas on the building's north edge. */
function drawAreaBeams(input: SunbeamInput, sun: Sun): void {
  for (const area of input.scene.areas.values()) {
    if (area.layout.rect.y !== 0) continue;
    if (area.room && area.room.phase !== 'ready') continue;
    const windows = area.wallItems.filter((item) => item.kind === 'window');
    if (!windows.length) continue;
    const pixels = area.px;
    drawStrips(input, sun, windows, { x: pixels.x, y: pixels.y + 2 * TILE, w: pixels.w, h: pixels.h - 3 * TILE });
  }
}

/** Beams of the corridor windows that look into the courtyards of the empty slots. */
function drawShellBeams(input: SunbeamInput, sun: Sun): void {
  const { scene } = input;
  for (const shell of scene.shells) {
    if (shell.rect.y !== 0 || scene.roomInSlot(shell.slot)) continue;
    const windows = scene.shellWindows.filter((item) => item.areaId === `shell:${shell.slot}`);
    drawStrips(input, sun, windows, { x: shell.rect.x * TILE, y: CORRIDOR_Y * TILE, w: shell.rect.w * TILE, h: CORRIDOR_H * TILE });
  }
}

/** Draws the sun strips of every north window (nothing when the sun is down). */
export function drawSunbeams(input: SunbeamInput): void {
  const beam = sunbeamAt(input.ambient.hour);
  if (!beam) return;
  const image = beamSprite(mixRgb(SUN_NOON, SUN_HORIZON, input.ambient.warm));
  input.ctx.globalCompositeOperation = 'lighter';
  const sun: Sun = { alpha: beam.alpha, skew: beam.skew, len: beam.len, image };
  drawAreaBeams(input, sun);
  drawShellBeams(input, sun);
}
