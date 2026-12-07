// The fighting game: purple stage, two fighters (red and blue) closing in and trading punches, life bars that shrink with each hit
// and a blinking "KO" when one runs out (then the round restarts).
import type { Rect } from '../api.type';
import { frac, h32, type Pen } from './fill.util';
import { drawBanner } from './tv-banner.component';

/** Duration of one round, in ms. */
const ROUND_MS = 9000;
/** The fight part of the round (the rest is the KO); a fraction of the round. */
const FIGHT_PORTION = 0.82;
/** The winner loses this fraction of what the loser does. */
const WINNER_DAMAGE = 0.55;
const FIGHTER_BODY = ['#e8454a', '#3d7ce0'];
/** The value of `hitter` when nobody throws a punch. */
const NOBODY = 2;
const SKIN = '#f2c3a0';

/** Where a round stands at an instant. */
interface FightRound {
  /** The round clock: the time shifted by a per-screen offset. */
  elapsed: number;
  /** Progress through the round, 0..1. */
  progress: number;
  /** Which fighter (0 red, 1 blue) loses this round. */
  loser: number;
  /** Who throws a punch right now: 0 the red one, 1 the blue one, NOBODY (also during the KO). */
  hitter: number;
  knockedOut: boolean;
}

/** Computes the state of the current round; the loser is drawn per round. */
function roundAt(time: number, seed: number): FightRound {
  const elapsed = time + (seed % 991) * 17;
  const progress = frac(elapsed / ROUND_MS);
  const knockedOut = progress >= FIGHT_PORTION;
  return {
    elapsed,
    progress,
    loser: h32(seed, Math.floor(elapsed / ROUND_MS)) & 1,
    hitter: knockedOut ? NOBODY : h32(seed, Math.floor(elapsed / 300)) % 3,
    knockedOut,
  };
}

/** Height of the wooden floor strip at the bottom of the stage. */
function floorHeight(h: number): number {
  return Math.max(2, Math.floor(h / 4));
}

/** The stage: purple backdrop in two bands and the wooden floor. */
function drawStage(pen: Pen, box: Rect): void {
  const { x, y, w, h } = box;
  const floor = floorHeight(h);
  pen.ink('#3b2a6b').rect(x, y, w, h);
  pen.ink('#4b3784').rect(x, y + Math.floor(h / 3), w, Math.floor(h / 3));
  pen.ink('#7a4f2a').rect(x, y + h - floor, w, floor);
  pen.ink('#a8723f').rect(x, y + h - floor, w, 1);
}

/** Life bars at the top: the loser's drains fully, the winner's less. */
function drawLifeBars(pen: Pen, box: Rect, round: FightRound): void {
  const { x, y, w } = box;
  const barWidth = Math.max(3, Math.floor(w / 2) - 2);
  const fight = Math.min(1, round.progress / FIGHT_PORTION);
  for (let who = 0; who < 2; who++) {
    const barX = who === 0 ? x + 1 : x + w - 1 - barWidth;
    const life = Math.max(0, 1 - fight * (who === round.loser ? 1 : WINNER_DAMAGE));
    const lifeWidth = Math.round(barWidth * life);
    pen.ink('#5a1d2a').rect(barX, y + 1, barWidth, 2);
    if (lifeWidth > 0)
      pen.ink(life > 0.35 ? '#ffd84d' : '#ff6b4a').rect(who === 0 ? barX : barX + barWidth - lifeWidth, y + 1, lifeWidth, 2);
  }
}

/** Where the fighters stand: the ground line, the middle of the stage and the distance between them. */
interface Arena {
  ground: number;
  middle: number;
  gap: number;
}

/** A knocked-out fighter lying on the floor. */
function drawFallenFighter(pen: Pen, who: number, spot: { x: number; ground: number }): void {
  pen.ink(FIGHTER_BODY[who]).rect(spot.x - 1, spot.ground - 2, 4, 2);
  pen.ink(SKIN).rect(who === 0 ? spot.x - 3 : spot.x + 3, spot.ground - 2, 2, 2);
}

/** One fighter: head, body, legs and the arm (stretched when punching); flashes white when being hit. */
function drawFighter(pen: Pen, arena: Arena, who: number, round: FightRound): void {
  const left = who === 0 ? arena.middle - arena.gap - 2 : arena.middle + arena.gap;
  if (round.knockedOut && who === round.loser) {
    drawFallenFighter(pen, who, { x: left, ground: arena.ground });
    return;
  }
  const hit = round.hitter === 1 - who;
  const punching = round.hitter === who;
  const bob = Math.floor(round.elapsed / 220 + who) % 2;
  pen.ink(hit ? '#ffffff' : SKIN).rect(left, arena.ground - 7 + bob, 2, 2);
  pen.ink(hit ? '#ffffff' : FIGHTER_BODY[who]).rect(left, arena.ground - 5 + bob, 2, 3);
  pen.ink('#2b2530');
  pen.rect(left, arena.ground - 2, 1, 2);
  pen.rect(left + 1, arena.ground - 2, 1, 2);
  const armX = who === 0 ? left + 2 : left - (punching ? 3 : 1);
  pen.ink(SKIN).rect(armX, arena.ground - 5 + bob, punching ? 3 : 1, 1);
}

/** Fight: stage, life bars and the two fighters approaching and trading punches, with a "KO" flashing at the end of the round. */
export function drawFight(pen: Pen, box: Rect, time: number, seed: number): void {
  const { x, y, w, h } = box;
  const round = roundAt(time, seed);
  drawStage(pen, box);
  drawLifeBars(pen, box, round);
  // Fighters approach and back off; on punches one arm stretches and the other flashes white.
  const gap = Math.max(3, Math.round(w * (0.18 + 0.12 * Math.abs(Math.sin(round.elapsed / 900)))));
  const arena: Arena = { ground: y + h - floorHeight(h), middle: x + Math.floor(w / 2), gap };
  for (let who = 0; who < 2; who++) drawFighter(pen, arena, who, round);
  if (round.knockedOut && Math.floor(round.elapsed / 200) % 2 === 0 && w >= 12 && h >= 9) drawBanner(pen, 'KO', box, '#ffd84d');
}
