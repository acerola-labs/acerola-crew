// Screens: picks the program for a screen mode and paints it inside its frame, clipped so it never spills out.
import type { Rect, ScreenMode } from '../api.type';
import { clipTo, Pen, roundedRect, type Ctx } from './fill.util';
import { drawFight } from './game-fight.component';
import { drawRace } from './game-race.component';
import { drawAlert, drawBrowser, drawChat, drawDocs, drawSearch, drawTasks } from './screen-apps.component';
import { drawCode, drawIdle, drawOff, drawStandby, drawTerminal } from './screen-basic.component';
import { drawProgress } from './screen-progress.component';
import type { ScreenPainter } from './screen.type';
import { drawCartoon } from './tv-cartoon.component';
import { drawFootball } from './tv-football.component';
import { drawSoap } from './tv-soap.component';

/** TV programs, picked by the seed: football, soap opera, cartoon. */
const TV_PROGRAMS: readonly ScreenPainter[] = [drawFootball, drawSoap, drawCartoon];

/** Video games, picked by the seed: split-screen race, fight. */
const VIDEO_GAMES: readonly ScreenPainter[] = [drawRace, drawFight];

/** Show: a TV program fixed by the seed (seed % 3: football, soap opera, cartoon). */
const drawShow: ScreenPainter = (pen, box, time, seed) => TV_PROGRAMS[seed % TV_PROGRAMS.length](pen, box, time, seed);

/** Game: a video game fixed by the seed (seed % 2: race, fight). */
const drawGame: ScreenPainter = (pen, box, time, seed) => VIDEO_GAMES[seed % VIDEO_GAMES.length](pen, box, time, seed);

/** The program of every screen mode; the compiler rejects a mode left without one. */
const SCREEN_PROGRAMS: Readonly<Record<ScreenMode, ScreenPainter>> = {
  off: drawOff,
  standby: drawStandby,
  idle: drawIdle,
  code: drawCode,
  terminal: drawTerminal,
  browser: drawBrowser,
  search: drawSearch,
  chat: drawChat,
  docs: drawDocs,
  tasks: drawTasks,
  progress: drawProgress,
  show: drawShow,
  game: drawGame,
  alert: drawAlert,
};

/**
 * Paints a screen program inside the rectangle `area` at wall-clock `time` (ms); `seed` makes each screen a little different.
 * The cost per frame depends only on the screen size, never on `time`.
 */
// quality-allow: the five parameters mirror the drawScreen member of the Art interface in api.type.ts
export function drawScreen(ctx: Ctx, area: Rect, mode: ScreenMode, time: number, seed: number): void {
  const box = roundedRect(area);
  if (box.w <= 0 || box.h <= 0) return;
  clipTo(box.x, box.y, box.w, box.h);
  SCREEN_PROGRAMS[mode]?.(new Pen(ctx), box, time, seed >>> 0);
}
