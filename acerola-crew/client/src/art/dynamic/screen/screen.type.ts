// Shapes shared by the screen drawings.
import type { Rect } from '../../api.type';
import type { Pen } from '../fill.util';

/** The moment a drawing is rendered at: the wall-clock time in ms and the per-screen seed. */
export interface Clock {
  time: number;
  seed: number;
}

/** Paints one screen program inside `box` (whole pixels) at `time` for the given unsigned `seed`. */
export type ScreenPainter = (pen: Pen, box: Rect, time: number, seed: number) => void;
