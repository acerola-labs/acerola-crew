// Pixel art of the small held items that are stamped from rows of cells (see PixelBuf.stamp): each sprite is a list of rows and
// a palette that maps the cell letters to colors. Items drawn with a few rectangles live in held-item.ts.
import type { Palette } from '../../../core/pixbuf/pixbuf.module';

/** A stampable sprite: rows of cells and what each cell letter stands for. */
export interface ItemSprite {
  rows: readonly string[];
  palette: Palette;
}

/** A coffee mug with the handle on the right. */
export const MUG: ItemSprite = {
  rows: ['wwwo', 'cccw', 'rrrh', 'wwwh', 'www.'],
  palette: { w: '#f4f2ee', c: '#6b4226', r: '#e2604f', h: '#cfcac0', o: '#f4f2ee' },
};

/** A cup of water: a blue rim and a white body. */
export const WATER_CUP: ItemSprite = {
  rows: ['bbb', 'www', 'www', '.w.'],
  palette: { b: '#9ad4f5', w: '#eef6fb' },
};

/** A table tennis paddle: red face, wooden handle. */
export const PADDLE: ItemSprite = {
  rows: ['.rr.', 'rRrr', 'rrrd', '.rd.', '.h..', '.h..'],
  palette: { r: '#d64545', R: '#ef7a6a', d: '#a83232', h: '#6b4a32' },
};

/** A lipstick lying down, its red tip toward the mouth. */
export const LIPSTICK: ItemSprite = {
  rows: ['rgG'],
  palette: { r: '#d8365a', g: '#f0c75a', G: '#b38a2e' },
};

/** A black comb, teeth down. */
export const COMB: ItemSprite = {
  rows: ['cccc', 'c.c.'],
  palette: { c: '#3d4252' },
};

/**
 * The popcorn bucket (6x7, top-left = start of the popcorn): popcorn spilling over the top, a light rim and vertical red and
 * white stripes that narrow downward. Light from the top left.
 */
export const POPCORN: ItemSprite = {
  rows: ['.pk.p.', 'kpypkK', 'aAAAAa', 'lwrwrW', 'lwrwrW', 'lwrwrW', '.wrwr.'],
  palette: {
    p: '#fff9e6', // popcorn (light)
    k: '#f3e3b8', // popcorn (shade)
    K: '#e2cc92',
    y: '#ffd75e', // butter
    a: '#e9e3d6', // rim (edges)
    A: '#fbf8f1', // rim
    l: '#ef6457', // red stripe, lit (left edge)
    r: '#d8413f', // red stripe
    w: '#f6f1e6', // white stripe
    W: '#cfc6b6', // white stripe in shade (right edge)
  },
};

/** A game controller (7x3): graphite body with a glint, a dark d-pad and two buttons. */
export const CONTROLLER: ItemSprite = {
  rows: ['.hLLLL.', 'LdLLrbL', 'cc...cc'],
  palette: { L: '#4c5263', h: '#737b8f', d: '#1d2029', r: '#e8545a', b: '#4f8fe6', c: '#363b48' },
};

/** The controller in profile (2x3). */
export const CONTROLLER_SIDE: ItemSprite = { rows: ['hLL', 'cLr'], palette: CONTROLLER.palette };

/** A phone (3x5) with the screen lit blue; in profile (2x4) the edge, the screen turned toward the face. */
export const PHONE: ItemSprite = {
  rows: ['dDd', 'dBd', 'dbd', 'dbd', 'ddd'],
  palette: { d: '#2b2f3a', D: '#5a6172', b: '#6fbdf0', B: '#c8eaff' },
};

/** The phone in profile. */
export const PHONE_SIDE: ItemSprite = { rows: ['dB', 'db', 'db', 'dd'], palette: PHONE.palette };
