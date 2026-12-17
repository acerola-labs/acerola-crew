// Cached gradient sprites of the lighting: lamp halos, the night vignette of lit rooms and sunbeams.
import type { Rgb } from '../daylight.module';

const halos = new Map<string, HTMLCanvasElement>();
let vignette: HTMLCanvasElement | null = null;
const beams = new Map<string, HTMLCanvasElement>();

/** Side (px) of the vignette sprite. */
const VIGNETTE_SIZE = 64;
/** Size (px) of a sunbeam sprite. */
const BEAM_WIDTH = 8;
const BEAM_HEIGHT = 64;

/**
 * Halo for the light map: radial gradient of the color (opaque at the center) down to transparent. Drawn
 * with 'lighten', it brightens the map up to the lamp color without ever darkening what is already lit.
 */
export function haloSprite(color: Rgb, size: number): HTMLCanvasElement {
  const key = `${color.join(',')}:${size}`;
  let sprite = halos.get(key);
  if (sprite) return sprite;
  sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const ctx = sprite.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  const [red, green, blue] = color;
  gradient.addColorStop(0, `rgba(${red},${green},${blue},1)`);
  gradient.addColorStop(0.35, `rgba(${red},${green},${blue},0.8)`);
  gradient.addColorStop(0.7, `rgba(${red},${green},${blue},0.3)`);
  gradient.addColorStop(1, `rgba(${red},${green},${blue},0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  halos.set(key, sprite);
  return sprite;
}

/** Vignette (multiplied) of the rooms lit at night: neutral center, corners a little darker and warmer. */
export function vignetteSprite(): HTMLCanvasElement {
  if (vignette) return vignette;
  const size = VIGNETTE_SIZE;
  vignette = document.createElement('canvas');
  vignette.width = size;
  vignette.height = size;
  const ctx = vignette.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size * 0.45, 0, size / 2, size * 0.45, size * 0.62);
  gradient.addColorStop(0, 'rgb(255,255,255)');
  gradient.addColorStop(0.5, 'rgb(252,248,242)');
  gradient.addColorStop(1, 'rgb(212,196,176)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return vignette;
}

/** Sunbeam (vertical gradient: strong next to the window, fading out at the end), with soft side edges. */
export function beamSprite(color: Rgb): HTMLCanvasElement {
  const key = color.join(',');
  let sprite = beams.get(key);
  if (sprite) return sprite;
  sprite = document.createElement('canvas');
  sprite.width = BEAM_WIDTH;
  sprite.height = BEAM_HEIGHT;
  const ctx = sprite.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, BEAM_HEIGHT);
  gradient.addColorStop(0, `rgba(${color[0]},${color[1]},${color[2]},0.9)`);
  gradient.addColorStop(0.55, `rgba(${color[0]},${color[1]},${color[2]},0.55)`);
  gradient.addColorStop(1, `rgba(${color[0]},${color[1]},${color[2]},0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, BEAM_WIDTH, BEAM_HEIGHT);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, 0, 1, BEAM_HEIGHT);
  ctx.fillRect(BEAM_WIDTH - 1, 0, 1, BEAM_HEIGHT);
  beams.set(key, sprite);
  return sprite;
}
