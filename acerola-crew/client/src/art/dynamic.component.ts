// Animated drawings called every frame: screens, kanban board, window view and clock. The code lives in ./dynamic/; this file is the
// single entry point the rest of the art code imports from.
export { drawBoard } from './dynamic/board.component';
export { drawClock } from './dynamic/clock.component';
export { drawScreen } from './dynamic/screen/screen.component';
export { FOOTBALL_GOAL_AT, FOOTBALL_LANCE_MS, footballLance } from './dynamic/tv/football.component';
export { drawWindowView } from './dynamic/window-view.component';
