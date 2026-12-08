// Cached canvases of the seasonal decoration: the themed prop sprites and the soft light glow.
import type { Sprite } from '../../art/api.type';
import { renderSeasonalProp, type SeasonalProp } from '../../art/seasonal.util';
import type { SeasonalTheme } from '../api.module';
import { paletteOf } from './seasonal-palette.data';

/** Side of the square glow canvas, px. */
const GLOW_SIZE = 34;
const GLOW_CENTER = GLOW_SIZE / 2;

const propSprites = new Map<SeasonalProp, Sprite>();

/** The sprite of a seasonal prop, rendered once and cached. */
export function propSprite(kind: SeasonalProp): Sprite {
  let sprite = propSprites.get(kind);
  if (!sprite) {
    const { buf, ax: anchorX, ay: anchorY } = renderSeasonalProp(kind);
    const canvas = document.createElement('canvas');
    canvas.width = buf.w;
    canvas.height = buf.h;
    canvas.getContext('2d')!.putImageData(new ImageData(buf.data, buf.w, buf.h), 0, 0);
    sprite = { canvas, ax: anchorX, ay: anchorY };
    propSprites.set(kind, sprite);
  }
  return sprite;
}

const glows = new Map<SeasonalTheme, HTMLCanvasElement>();

/** A radial glow in the theme's light color, rendered once per theme and cached. */
export function glowSprite(theme: SeasonalTheme): HTMLCanvasElement {
  let canvas = glows.get(theme);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = GLOW_SIZE;
    const ctx = canvas.getContext('2d')!;
    const glow = ctx.createRadialGradient(GLOW_CENTER, GLOW_CENTER, 1, GLOW_CENTER, GLOW_CENTER, GLOW_CENTER);
    glow.addColorStop(0, paletteOf(theme)?.glowCenter ?? '#d8a5ed');
    glow.addColorStop(1, 'rgba(255,220,180,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
    glows.set(theme, canvas);
  }
  return canvas;
}
