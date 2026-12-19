// Pixel data of the small shell-wait sprites: the glyphs of the "xN" badge and the fallback icon templates.
import type { IconName } from '../../art/api.type';

/** 3x5 glyphs (rows of 3 bits) for the badge. */
export const BADGE_GLYPHS: Readonly<Record<string, readonly string[]>> = {
  '×': ['000', '101', '010', '101', '000'],
  '+': ['000', '010', '111', '010', '000'],
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['110', '001', '010', '100', '111'],
  '3': ['110', '001', '010', '001', '110'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '110', '001', '110'],
  '6': ['011', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '110'],
};

/** Badge background (dark pill). */
export const BADGE_BACKGROUND = '#2b3346';
/** Badge border. */
export const BADGE_EDGE = '#151a26';
/** Badge digit color. */
export const BADGE_FOREGROUND = '#ffe08a';

/** A fallback icon drawn from text rows and a palette. */
export interface IconTemplate {
  /** One string per pixel row; each character is a palette key and `.` is empty. */
  rows: readonly string[];
  /** Color of each palette key. */
  palette: Readonly<Record<string, string>>;
  /** 1 px dark outline (the cobweb goes without: thin threads). */
  outline?: boolean;
}

/** Color of the 1 px icon outline. */
export const ICON_OUTLINE = '#2a3142';

/** Fallback icon templates, for the icons the art module may not have yet. */
export const ICON_TEMPLATES: Partial<Record<IconName, IconTemplate>> = {
  hourglass: {
    rows: ['oooooooo', '.owwwwo.', '.oyyyyo.', '..oyyo..', '...oo...', '..owwo..', '.owyywo.', '.oyyyyo.', 'oooooooo'],
    palette: { o: '#8a5a2b', w: '#e8f4ff', y: '#ffd166' },
  },
  hourglass_flip: {
    rows: ['...oo...', '..owwo..', '.owwyyo.', 'oowyyyoo', 'o.oyyo.o', 'oowwwwoo', '.owwwwo.', '..owwo..', '...oo...'],
    palette: { o: '#8a5a2b', w: '#e8f4ff', y: '#ffd166' },
  },
  cobweb: {
    rows: [
      'w....w....w.',
      '.w...w...w..',
      '..wwwwwww...',
      '..w.w.w.w...',
      '.wwwwwwwww..',
      '..w.w.w.w...',
      '...wwwwww...',
      '....w.w.....',
      '.....ww.....',
      '......s.....',
      '......s.....',
      '.....kkk....',
    ],
    palette: { w: '#e9eef7', s: '#c9d1de', k: '#2b2b33' },
    outline: false,
  },
  storm: {
    rows: ['...cccc....', '.cccwwccc..', 'cwwwwwwwcc.', 'cwwwwwwwwwc', '.cccccyccc.', '.....yy....', '....yy.....', '.....y.....'],
    palette: { c: '#7d8799', w: '#c3cad6', y: '#ffd23f' },
  },
};
