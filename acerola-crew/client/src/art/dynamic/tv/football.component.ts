// The football program of the TV: a striped pitch, two teams of dots that follow the ball and a scoreboard in the corner. Every
// play (7 s) the ball runs to one of the goals; at the end it goes in and the screen flashes "GOL" (yellow border).
import type { Rect } from '../../api.type';
import { frac, h32, type Pen } from '../fill.util';
import { drawBanner } from './banner.component';

/** Duration of one play of the TV football (the ball leaves the middle and ends in the goal). */
export const FOOTBALL_LANCE_MS = 7000;
/** From this fraction of the play on the ball is in the goal and the screen flashes "GOL". */
export const FOOTBALL_GOAL_AT = 0.8;

const PLAYERS_PER_TEAM = 3;
const TEAM_COLORS = ['#e8454a', '#3d7ce0'];
const TEAM_SCORE_COLORS = ['#ffffff', '#9fc4ff'];
const LINE_COLOR = '#cfeccd';
/** The scoreboard resets after this many plays. */
const PLAYS_PER_SCOREBOARD = 4;

/** Where the ball is, in whole pixels. */
interface Ball {
  x: number;
  y: number;
}

/**
 * The football play at instant `time` (same `time`/`seed` as drawScreen('show')): play number, progress (0..1) and whether the
 * ball goes to the right goal. Exported so the world can sync the crowd with the "GOL" on the screen.
 */
export function footballLance(
  time: number,
  seed: number,
): { lance: number; progress: number; right: boolean; period: number; goalAt: number } {
  const shifted = (time + (seed % 997) * 13) / FOOTBALL_LANCE_MS;
  const lance = Math.floor(shifted);
  return { lance, progress: frac(shifted), right: (h32(seed, lance) & 1) === 1, period: FOOTBALL_LANCE_MS, goalAt: FOOTBALL_GOAL_AT };
}

/** Striped grass, the halfway line with its center circle and the two goals. */
function drawPitch(pen: Pen, box: Rect): void {
  const { x, y, w, h } = box;
  pen.ink('#3f9a4a').rect(x, y, w, h);
  for (let i = 0; i * 4 < w; i += 2) pen.ink('#48a855').rect(x + i * 4, y, 4, h);
  const midX = x + Math.floor(w / 2);
  const midY = y + Math.floor(h / 2);
  pen.ink(LINE_COLOR).rect(midX, y, 1, h);
  if (h >= 9) {
    pen.rect(midX - 2, midY - 1, 1, 3);
    pen.rect(midX + 2, midY - 1, 1, 3);
    pen.rect(midX - 1, midY - 2, 3, 1);
    pen.rect(midX - 1, midY + 2, 3, 1);
  }
  const goalHeight = Math.max(3, Math.floor(h / 3));
  pen.ink('#ffffff');
  pen.rect(x, midY - Math.floor(goalHeight / 2), 1, goalHeight);
  pen.rect(x + w - 1, midY - Math.floor(goalHeight / 2), 1, goalHeight);
}

/** The ball's position during a play: it starts in the middle and, eased, ends inside the drawn goal, swaying on the way. */
function ballPosition(box: Rect, play: { progress: number; right: boolean }, seed: number): Ball {
  const { x, y, w, h } = box;
  const progress = Math.min(1, play.progress / FOOTBALL_GOAL_AT);
  const eased = progress * progress * (3 - 2 * progress);
  const span = Math.floor(w / 2) - 1;
  const sway = Math.round(Math.sin(progress * Math.PI * 3 + (seed % 7)) * Math.max(1, (h - 6) / 3) * (1 - eased));
  return {
    x: x + Math.floor(w / 2) + Math.round((play.right ? 1 : -1) * span * eased),
    y: y + Math.floor(h / 2) + sway,
  };
}

/** Everything a player needs to know to be drawn. */
interface PlayerScene {
  box: Rect;
  ball: Ball;
  time: number;
  seed: number;
}

/** One player: returns to its base position and is pulled toward the ball by a per-player amount. */
function drawPlayer(pen: Pen, scene: PlayerScene, index: number): void {
  const { x, y, w, h } = scene.box;
  const red = index < PLAYERS_PER_TEAM;
  const hash = h32(scene.seed + index * 31, 7);
  const baseX = x + Math.floor(w / 2) + (red ? -1 : 1) * Math.floor((w / 2) * (0.25 + (index % 3) * 0.22));
  const baseY = y + 2 + Math.floor(((index % 3) + 0.5) * ((h - 4) / 3));
  const pull = 0.35 + (hash % 5) * 0.08;
  const jitter = Math.round(Math.sin(scene.time / (420 + (hash % 300)) + index) * 1.2);
  const playerX = Math.round(baseX + (scene.ball.x - baseX) * pull) + jitter;
  const playerY = Math.round(baseY + (scene.ball.y - baseY) * pull * 0.6);
  pen.ink(red ? TEAM_COLORS[0] : TEAM_COLORS[1]).rect(playerX, playerY - 1, 1, 2);
}

/** Corner scoreboard: a marker per team and a tick per goal (resets every four plays). */
function drawScoreboard(pen: Pen, box: Rect, play: number, seed: number): void {
  const { x, y } = box;
  const goals = [0, 0];
  for (let j = play - (play % PLAYS_PER_SCOREBOARD); j < play; j++) goals[h32(seed, j) & 1]++;
  pen.ink('rgba(12,16,28,0.8)').rect(x + 1, y + 1, 11, 3);
  pen.ink(TEAM_COLORS[0]).rect(x + 2, y + 2, 1, 1);
  pen.ink(TEAM_SCORE_COLORS[0]);
  for (let goal = 0; goal < goals[0]; goal++) pen.rect(x + 4 + goal, y + 2, 1, 1);
  pen.ink(TEAM_COLORS[1]).rect(x + 9, y + 2, 1, 1);
  pen.ink(TEAM_SCORE_COLORS[1]);
  for (let goal = 0; goal < goals[1]; goal++) pen.rect(x + 7 - goal, y + 2, 1, 1);
}

/** The blinking yellow border and the "GOL" banner shown once the ball is in. */
function drawGoalFlash(pen: Pen, box: Rect, time: number): void {
  const { x, y, w, h } = box;
  const color = Math.floor(time / 180) % 2 === 0 ? '#ffd84d' : '#ffffff';
  pen.ink(color);
  pen.rect(x, y, w, 1);
  pen.rect(x, y + h - 1, w, 1);
  pen.rect(x, y, 1, h);
  pen.rect(x + w - 1, y, 1, h);
  if (w >= 15 && h >= 9) drawBanner(pen, 'GOL', box, color);
}

/** Football: pitch, ball, two teams of dots following it, scoreboard and the "GOL" flash at the end of each play. */
export function drawFootball(pen: Pen, box: Rect, time: number, seed: number): void {
  const play = footballLance(time, seed);
  drawPitch(pen, box);
  // The play: the ball leaves the middle and ends inside one of the goals (side drawn per play).
  const ball = ballPosition(box, play, seed);
  const scene: PlayerScene = { box, ball, time, seed };
  for (let i = 0; i < PLAYERS_PER_TEAM * 2; i++) drawPlayer(pen, scene, i);
  pen.ink('rgba(10,40,10,0.45)').rect(ball.x, ball.y + 1, 1, 1);
  pen.ink('#ffffff').rect(ball.x, ball.y, 1, 1);
  if (box.w >= 16 && box.h >= 9) drawScoreboard(pen, box, play.lance, seed);
  if (play.progress >= FOOTBALL_GOAL_AT) drawGoalFlash(pen, box, time);
}
