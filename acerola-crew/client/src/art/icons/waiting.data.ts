import type { Palette } from '../core/pixbuf/pixbuf.module';
import type { IconDef } from '../icon-def.type';

// Hourglass: wooden caps, bluish glass with a highlight on the left and golden sand.
const HOURGLASS_PAL: Palette = {
  t: '#e6b37a', // wood (highlight)
  c: '#c48a52', // wood
  C: '#8f5d36', // wood (shadow)
  g: '#e4f3fc', // glass
  w: '#ffffff', // reflection
  G: '#a6c9e3', // glass in shadow (right)
  s: '#f5c451', // sand
  S: '#d6952a', // sand in shadow
};

/** Icons shown while an agent waits or fails: hourglass (two frames), cobweb, storm cloud and greeting wave. */
export const WAITING_ICONS = {
  hourglass: {
    // Upright: almost all the sand on top, a thread falling and a small mound below.
    rows: [
      'tcccccccC',
      'CCCCCCCCC',
      '.wgggggG.',
      '.wsssssG.',
      '..wsssG..',
      '...gSG...',
      '..wgsgG..',
      '.wggsggG.',
      '.wgsssSG.',
      'tcccccccC',
      'CCCCCCCCC',
    ],
    pal: HOURGLASS_PAL,
  },
  hourglass_flip: {
    // The same hourglass on its side (half turn): the sand runs to the lower side of both bulbs.
    // Alternated with 'hourglass' (same anchor at the bottom center) it looks like it turns over the head.
    rows: [
      'tc.......tc',
      'tcw.....Gtc',
      'tcwg...gGtc',
      'tcggg.ggGtc',
      'tcsssSggGtc',
      'tcsss.ggGtc',
      'tcSs...sStc',
      'tcS.....Stc',
      'tc.......tc',
    ],
    pal: { ...HOURGLASS_PAL, t: '#d9a46c', c: '#a8723f' },
  },
  cobweb: {
    // Corner cobweb, triangular (the corner is at the top left; mirror it for other corners):
    // edge strands, the diagonal ray and two quarter-circle arcs; a little spider with light
    // eyes on the outer edge. White strands with a translucent outline only on the silhouette (the cells
    // stay almost clean), legible on both the light floor and the dark upholstery.
    rows: [
      'wwwwwwwwwwww',
      'wf...w....w.',
      'w.f..w....w.',
      'w..fw.....w.',
      'w..wf....w..',
      'www..f...w..',
      'w.....f.w...',
      'w......w....',
      'w.....w.l.l.',
      'w...ww.lkKkl',
      'wwww....eke.',
      'w......l...l',
    ],
    pal: { w: '#ffffff', f: '#d3dbe5', k: '#3a3346', K: '#6f6287', e: '#fff7d6', l: '#55496a' },
    outlineAlpha: 0.6,
    holeOutlineAlpha: 0.14,
  },
  storm: {
    // Heavy rain cloud with a yellow lightning bolt (something failed).
    rows: [
      '...hHHh....',
      '.hhHHHHhhh.',
      'hhHhhhhhhcc',
      'cccccccccdd',
      '.dddddddddd',
      '......yo..b',
      '.b...yo...B',
      '.B..yyyyo..',
      '......yo...',
      '.b...yo....',
      '.B...o.....',
    ],
    pal: { h: '#8d97ab', H: '#b3bccc', c: '#6b7489', d: '#4f566a', y: '#ffd84d', o: '#e3a530', b: '#9fd2f6', B: '#5a9fd8' },
  },
  wave: {
    rows: ['..s.s.s..', '..s.s.s.s', '..s.s.s.s', 's.sssssss', 'sssssssss', '.sssssssd', '..ssssssd', '...ssssd.'],
    pal: { s: '#ffd2a8', d: '#e0a87a' },
  },
} satisfies Record<string, IconDef>;
