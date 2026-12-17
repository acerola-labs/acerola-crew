// Small desk objects (pure): mug, papers, keyboard, mouse, pencil cup, succulent, photo frame and book.
import type { Rect } from '../api.type';
import { shade } from '../core/color/color.module';
import type { PixelBuf } from '../core/pixbuf/pixbuf.module';

/** Soft shadow of an object resting on a surface (1px, to the right/below). */
export const SURFACE_SHADOW = 'rgba(60,40,40,0.2)';
/** Firmer contact shadow for objects on a white top (otherwise they "vanish" into the white). */
export const SURFACE_SHADOW_LIGHT = 'rgba(40,46,70,0.3)';

/**
 * Tone of the desk objects: 'light' (default, on wood), 'onLight' (one step darker and with a firmer
 * shadow, for a white top) or 'dark'.
 */
export type DeskItemTone = 'light' | 'onLight' | 'dark';

/** Colours of a keyboard in one tone. */
interface KeyboardPalette {
  base: string;
  key: string;
  edge: string;
  shadow: string;
}

const KEYBOARD_PALETTES: Readonly<Record<DeskItemTone, KeyboardPalette>> = {
  dark: { base: '#3d4250', key: '#5a6070', edge: '#2a2e38', shadow: SURFACE_SHADOW },
  onLight: { base: '#b9c0cc', key: '#e4e8ee', edge: '#7d8696', shadow: SURFACE_SHADOW_LIGHT },
  light: { base: '#d9dce2', key: '#f4f5f7', edge: '#a9aeb8', shadow: SURFACE_SHADOW },
};

/** Colours of a mouse in one tone. */
interface MousePalette {
  body: string;
  button: string;
}

const MOUSE_PALETTES: Readonly<Record<DeskItemTone, MousePalette>> = {
  dark: { body: '#3d4250', button: '#2a2e38' },
  onLight: { body: '#c3c9d3', button: '#7d8696' },
  light: { body: '#eceef1', button: '#b4b9c2' },
};

/** A 4x4 mug seen from the front: rim, coffee, coloured body and handle; shadow on the surface. */
export function mug(buf: PixelBuf, x: number, y: number, color: string): void {
  buf.hline(x + 1, x + 3, y + 3, SURFACE_SHADOW);
  buf.hline(x, x + 2, y, '#f4f2ee');
  buf.set(x + 1, y, '#6b4226');
  buf.rect(x, y + 1, 3, 2, color);
  buf.set(x, y + 1, shade(color, 0.12));
  buf.set(x + 2, y + 2, shade(color, -0.12));
  buf.set(x + 3, y + 1, shade(color, -0.08));
  buf.set(x + 3, y + 2, shade(color, -0.15));
}

/** A stack of two paper sheets (the lower one offset, the upper one with lines of text). */
export function papers(buf: PixelBuf, area: Rect, tone: DeskItemTone = 'light'): void {
  const { x, y, w, h } = area;
  const onLight = tone === 'onLight';
  buf.hline(x + 1, x + w, y + h, onLight ? SURFACE_SHADOW_LIGHT : SURFACE_SHADOW);
  if (onLight) buf.vline(x + w, y, y + h - 1, SURFACE_SHADOW_LIGHT);
  buf.rect(x + 1, y - 1, w, h, onLight ? '#c4bfb2' : '#dedad0');
  buf.rect(x, y, w, h, onLight ? '#fbfaf6' : '#f8f7f3');
  buf.hline(x, x + w - 1, y + h - 1, onLight ? '#b9b3a6' : '#d6d2c8');
  if (onLight) buf.vline(x + w - 1, y, y + h - 1, '#cfcabd');
  for (let i = 1; i < h - 1; i++) buf.hline(x + 1, x + 1 + Math.max(1, w - 3 - (i % 2)), y + i, onLight ? '#93a0b4' : '#b9c2d0');
}

/** A keyboard of the given width (3 pixels tall) with alternating keys. */
export function keyboard(buf: PixelBuf, area: Pick<Rect, 'x' | 'y' | 'w'>, tone: DeskItemTone = 'light'): void {
  const { x, y, w } = area;
  const pal = KEYBOARD_PALETTES[tone];
  buf.hline(x + 1, x + w, y + 3, pal.shadow);
  buf.rect(x, y, w, 3, pal.base);
  for (let i = 0; i < w - 1; i += 2) {
    buf.set(x + 1 + i, y, pal.key);
    buf.set(x + i, y + 1, pal.key);
  }
  buf.hline(x, x + w - 1, y + 2, pal.edge);
  if (tone === 'onLight') {
    buf.vline(x, y, y + 2, '#a3abb8');
    buf.vline(x + w - 1, y, y + 2, pal.edge);
  }
}

/** A 2x2 computer mouse with its shadow. */
export function mouse(buf: PixelBuf, x: number, y: number, tone: DeskItemTone = 'light'): void {
  const onLight = tone === 'onLight';
  const pal = MOUSE_PALETTES[tone];
  buf.hline(x + 1, x + 2, y + 2, onLight ? SURFACE_SHADOW_LIGHT : SURFACE_SHADOW);
  if (onLight) buf.set(x + 2, y + 1, SURFACE_SHADOW_LIGHT);
  buf.rect(x, y, 2, 2, pal.body);
  buf.set(x + 1, y + 1, pal.button);
  if (onLight) buf.set(x, y, '#e4e8ee');
}

/** A cup holding three pencils; (x, y) is the top left of the cup body. */
export function pencilCup(buf: PixelBuf, x: number, y: number): void {
  buf.set(x, y - 2, '#e05a5a');
  buf.set(x + 1, y - 3, '#3f7fd8');
  buf.set(x + 2, y - 2, '#f2c14e');
  buf.rect(x, y - 1, 3, 3, '#5b6272');
  buf.set(x, y - 1, '#7a8292');
}

/** A small succulent in a white pot. */
export function smallSucculent(buf: PixelBuf, x: number, y: number): void {
  buf.rect(x, y, 4, 3, '#e3e1db');
  buf.set(x + 3, y + 1, '#c2bfb7');
  buf.set(x + 3, y + 2, '#c2bfb7');
  buf.set(x + 1, y - 1, '#6fbf6a');
  buf.set(x + 2, y - 1, '#4c9a55');
  buf.set(x, y - 2, '#6fbf6a');
  buf.set(x + 3, y - 2, '#4c9a55');
  buf.set(x + 1, y - 3, '#8fd68a');
  buf.set(x + 2, y - 2, '#3e8a4c');
}

/** A tiny photo frame (4x4) with a landscape picture. */
export function photoFrame(buf: PixelBuf, x: number, y: number): void {
  buf.rect(x, y, 4, 4, '#3a3f4b');
  buf.rect(x + 1, y + 1, 2, 2, '#8fc8f0');
  buf.set(x + 1, y + 2, '#6fbf6a');
}

/** A book standing on a shelf: cover colour, shaded sides and page bands on tall books. */
export function book(buf: PixelBuf, area: Rect, color: string): void {
  const { x, y, w, h } = area;
  buf.rect(x, y, w, h, color);
  buf.vline(x, y, y + h - 1, shade(color, 0.1));
  buf.vline(x + w - 1, y, y + h - 1, shade(color, -0.12));
  if (h > 4) buf.hline(x, x + w - 1, y + 1, shade(color, 0.22));
  if (h > 6 && w > 1) buf.hline(x, x + w - 1, y + h - 3, shade(color, 0.22));
}
