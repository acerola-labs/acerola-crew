import type { Character } from '../../sim/character.module';
import type { Sim } from '../../sim/sim.module';
import type { FrameState } from './frame.type';

/** Time the ball takes to cross the table once (ms). */
const CROSSING_MS = 1100;
/** The ball is this far (px) in from the players' x when it is at either end. */
const BALL_INSET = 9;
/** Height of the ball's arc over the table (px) and the drop from the players' mean y to the table top. */
const ARC_HEIGHT = 6;
const TABLE_DROP = 9;

/** The two players of a match: the first to be listed and the last (so a third player would replace the second). */
function playersOf(
  sim: Sim,
  members: readonly { id: string; role: string; left: boolean }[],
): [Character | undefined, Character | undefined] {
  let first: Character | undefined;
  let second: Character | undefined;
  for (const member of members) {
    if (member.role !== 'player' || member.left) continue;
    if (!first) first = sim.chars.get(member.id);
    else second = sim.chars.get(member.id);
  }
  return [first, second];
}

/** The ball at this moment of the match: its position on the table, the height of its arc and the shadow's y. */
function ballAt(request: { left: Character; right: Character; sinceStart: number }): { x: number; shadowY: number; ballY: number } {
  const { left, right, sinceStart } = request;
  const phase = (sinceStart % (CROSSING_MS * 2)) / CROSSING_MS;
  const across = phase < 1 ? phase : 2 - phase;
  const x = left.x + BALL_INSET + (right.x - left.x - 2 * BALL_INSET) * across;
  const baseY = (left.y + right.y) / 2 - TABLE_DROP;
  const arc = Math.sin(Math.PI * ((across * 2) % 1)) * ARC_HEIGHT;
  return { x, shadowY: baseY, ballY: baseY - arc };
}

/** The ball of every ping-pong match in progress (a small shadow on the table and the white ball above it). */
export function drawPingPong(sim: Sim, frame: FrameState): void {
  const { ctx } = frame;
  for (const match of sim.social.gatherings) {
    if (match.kind !== 'pingpong' || match.phase !== 'run') continue;
    const [first, second] = playersOf(sim, match.members);
    if (!first || !second) continue;
    frame.motion = true;
    const [left, right] = first.x < second.x ? [first, second] : [second, first];
    const ball = ballAt({ left, right, sinceStart: frame.now - match.startAt });
    ctx.fillStyle = 'rgba(30,40,60,0.35)';
    ctx.fillRect(Math.round(ball.x) - 1, Math.round(ball.shadowY) + 1, 2, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(Math.round(ball.x) - 1, Math.round(ball.ballY) - 1, 2, 2);
  }
}
