import type { SeasonalTheme } from '../../api.module';

/** The part of the world (px) that the camera sees in one frame. */
export interface ViewRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What the player has selected or is pointing at, by id. */
export interface FrameSelection {
  agent: string | null;
  room: string | null;
  hover: string | null;
}

/** Everything the painters share while one frame is drawn. */
export interface FrameState {
  ctx: CanvasRenderingContext2D;
  /** Animation clock (ms). */
  now: number;
  /** Seconds since the previous frame. */
  dt: number;
  /** Device pixels per world pixel. */
  scale: number;
  view: ViewRect;
  /** Wall-clock date of the frame (the forced hour already applied). */
  date: Date;
  /** Hour of the day-night cycle (0..24). */
  hour: number;
  theme: SeasonalTheme;
  /** Set when something that moves was drawn: the loop then keeps its fast pace. */
  motion: boolean;
  selection: FrameSelection;
}
