// Pixel icons of the toolbar and panels, part 2: status, terminal, composer and Crew World icons.
import { pixelIcon } from '../pixel-icon.util';

/** Further icons as SVG markup (the shell hourglass, the terminal, the composer buttons and the city). */
export const EXTRA_ICONS = {
  // Hourglass (waiting for the shell): frame in the text color and amber sand falling.
  hourglass: pixelIcon(
    ['#########', '.#sssss#.', '.#sssss#.', '..#sss#..', '...#s#...', '...#s#...', '..#.s.#..', '.#..s..#.', '.#.sss.#.', '#########'],
    { '#': 'currentColor', s: '#f7c76b' }, // design-allow: pixel icon palette drawn as inline SVG
  ),
  // Terminal window with the ">_" prompt.
  terminal: pixelIcon([
    '##########',
    '#........#',
    '#.#......#',
    '#..#.....#',
    '#...#....#',
    '#..#.....#',
    '#.#..###.#',
    '#........#',
    '##########',
  ]),
  /** Person with a +: new agent (the + alone is already the camera "zoom in"). */
  newAgent: pixelIcon(['..##......', '.####.....', '.####...#.', '..##...###', '........#.', '.####.....', '######....', '######....']),
  delivery: pixelIcon([
    '...####...',
    '..#....#..',
    '.#......#.',
    '##########',
    '#....#...#',
    '#...###..#',
    '#....#...#',
    '#........#',
    '##########',
  ]),
  chevronLeft: pixelIcon(['....##', '...##.', '..##..', '.##...', '..##..', '...##.', '....##']),
  chevronRight: pixelIcon(['##....', '.##...', '..##..', '...##.', '..##..', '.##...', '##....']),
  mic: pixelIcon(['...##...', '..####..', '..####..', '..####..', '#.####.#', '#..##..#', '.#....#.', '..####..', '...##...', '..####..']),
  stopRec: pixelIcon(['........', '.######.', '.######.', '.######.', '.######.', '.######.', '.######.', '........']),
  attach: pixelIcon(['...###..', '..#...#.', '..#.#.#.', '..#.#.#.', '..#.#.#.', '..#.#.#.', '..#...#.', '...###..']),
  lock: pixelIcon(['..####..', '.##..##.', '.#....#.', '.#....#.', '########', '###..###', '###..###', '########', '########']),
  chevronDown: pixelIcon(['#......#', '##....##', '.##..##.', '..####..', '...##...']),
  chevronUp: pixelIcon(['...##...', '..####..', '.##..##.', '##....##', '#......#']),
  arrowDown: pixelIcon(
    ['...##...', '...##...', '...##...', '#######.', '.#####..', '..###...', '...#....'].map((row) => row.padEnd(8, '.')),
  ),
  /** Crew World city (World button): buildings of different heights. */
  city: pixelIcon([
    '......##..',
    '..##..##..',
    '..##.####.',
    '####.#..#.',
    '#..#.####.',
    '####.#..#.',
    '#..#.####.',
    '####.#..#.',
    '##########',
  ]),
  /** The office (button back from the city): a building with a door. */
  office: pixelIcon([
    '..######..',
    '..#.##.#..',
    '..######..',
    '..#.##.#..',
    '..######..',
    '..#.##.#..',
    '..##..##..',
    '..##..##..',
    '##########',
  ]),
} as const;
