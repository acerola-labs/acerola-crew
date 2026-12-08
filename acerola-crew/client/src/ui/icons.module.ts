// UI icons in pixel art (pixel maps -> SVG with crisp edges), matching the office. Every '#' is a pixel painted with
// currentColor; they render at 2 screen px per pixel. The pixel maps live in icons-core.data.ts and icons-extra.data.ts.
import { CORE_ICONS } from './icons-core.data';
import { EXTRA_ICONS } from './icons-extra.data';
import { pixelIcon } from './pixel-icon.util';

export { pixelIcon };

/** Every UI icon by name, as SVG markup. */
export const ICONS = { ...CORE_ICONS, ...EXTRA_ICONS } as const;

/** The name of a UI icon. */
export type IconKey = keyof typeof ICONS;

/** Pixel mark (used when /assets/brand/logo-mark.png does not exist): a building with lit windows. */
export const FALLBACK_MARK = pixelIcon(
  [
    '.....######.....',
    '.....#rrrr#.....',
    '..############..',
    '..#llllllllll#..',
    '..#lwwlwwlbbl#..',
    '..#lwwlwwlbbl#..',
    '..#llllllllll#..',
    '..#lbblwwlwwl#..',
    '..#lbblwwlwwl#..',
    '..#llllllllll#..',
    '..#lwwlddlbbl#..',
    '..#lwwlddlbbl#..',
    '..#llllddllll#..',
    '################',
  ],
  { '#': '#2b3550', l: '#dfe6f2', r: '#ff8a5b', w: '#ffd36b', b: '#7cc8ff', d: '#3a4566' }, // design-allow: pixel icon palette drawn as inline SVG
  'ui-px-icon ui-mark',
);
