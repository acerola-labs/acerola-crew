import { pixelIcon } from '../icons/icons.module';

/** Pixel icons of the timelapse: the top bar button, play, pause and the peak marker of the timeline. */
export const TIMELAPSE_ICONS = {
  // Clock with the go-back-in-time arrow.
  timelapse: pixelIcon([
    '....#####..',
    '..##.....#.',
    '##.#......#',
    '.###..#...#',
    '..##..#...#',
    '......###.#',
    '#.........#',
    '.#.......#.',
    '..#######..',
  ]),
  play: pixelIcon(['##......', '####....', '######..', '########', '######..', '####....', '##......']),
  pause: pixelIcon(['###..###', '###..###', '###..###', '###..###', '###..###', '###..###', '###..###']),
  peak: pixelIcon(['#####', '.###.', '..#..']),
};
