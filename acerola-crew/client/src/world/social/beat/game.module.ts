// The scripts of the two-player games: video game (best of 3, on the sofa) and arcade (one match, standing) play rounds with trash
// talk and an audience; ping-pong scores point by point. Both end in finishMatch.
import type { Character } from '../../sim/character.module';
import { active, players, TARGET, winChance, type Gathering, type Member } from '../gathering/gathering.module';
import * as Lines from '../lines.module';
import { finishMatch } from '../match-result.module';
import { personaFor } from '../persona.module';
import { between } from '../random.util';
import type { SocialStage } from '../stage.module';

const DEFAULT_SKILL = 0.5;
const DEFAULT_PING_PONG_TARGET = 5;
/** A game that lost a player ends right away, after this long. */
const WALKOVER_MS = 1_000;

/** Skill of the character behind a member (average when they are gone). */
function skillOf(stage: SocialStage, member: Member): number {
  const char = stage.charOf(member);
  return char ? personaFor(char.info.seed).skill : DEFAULT_SKILL;
}

/** Whether the first of the two players wins the point, by skill (one draw). */
function firstPlayerWins(stage: SocialStage, gathering: Gathering, [first, second]: Member[]): boolean {
  return gathering.rng() < winChance(skillOf(stage, first), skillOf(stage, second));
}

/** Not enough players left: the gathering winds down. Returns whether it did. */
function endIfShort(gathering: Gathering, playing: Member[], now: number): boolean {
  if (playing.length >= 2) return false;
  gathering.phase = 'final';
  gathering.until = now + WALKOVER_MS;
  return true;
}

function watchers(gathering: Gathering): Member[] {
  return active(gathering).filter((member) => member.role === 'watcher');
}

const TRASH_TALK_CHANCE = 0.75;
const GAME_AUDIENCE_CHEER_CHANCE = 0.35;
const GAME_AUDIENCE_SHOUT_CHANCE = 0.6;
const GAME_AUDIENCE_CHEER_MS = 1_300;

/** During a round: provocations from the players and cheering from the audience. */
function playRound(stage: SocialStage, gathering: Gathering, playing: Member[], now: number): void {
  const rng = gathering.rng;
  gathering.nextAt = now + between(rng, 2_000, 3_400);
  const speaker = stage.charOf(playing[gathering.step++ % 2]);
  if (speaker && rng() < TRASH_TALK_CHANCE) stage.say(speaker, Lines.pick(Lines.GAME.trash, rng, {}, gathering.lastLine), now);
  for (const watcher of watchers(gathering)) {
    if (!(rng() < GAME_AUDIENCE_CHEER_CHANCE)) continue;
    stage.act(watcher, { pose: 'cheer', ms: GAME_AUDIENCE_CHEER_MS }, now);
    const fan = stage.charOf(watcher);
    const favorite = stage.charOf(playing[Math.floor(rng() * 2)]);
    if (fan && favorite && rng() < GAME_AUDIENCE_SHOUT_CHANCE)
      stage.say(fan, Lines.pick(Lines.GAME.cheer, rng, { nome: favorite.info.name }), now);
  }
}

const ROUND_PAUSE_MS = 1_500;
const NEXT_BEAT_AFTER_ROUND_MS = 1_900;
const ROUND_ACT_MS = 1_500;

/** End of a round: someone scores; the match ends at the target, otherwise the winner crows and the next round is set. */
function endRound(stage: SocialStage, gathering: Gathering, playing: Member[], now: number): void {
  const rng = gathering.rng;
  const firstWins = firstPlayerWins(stage, gathering, playing);
  const [winner, loser] = firstWins ? [playing[0], playing[1]] : [playing[1], playing[0]];
  gathering.score[firstWins ? 0 : 1]++;
  if (Math.max(...gathering.score) >= (TARGET[gathering.kind] ?? 1)) return finishMatch(stage, { gathering, winner, loser }, now);
  const held = gathering.kind === 'videogame' ? 'controller' : 'none';
  stage.act(winner, { pose: 'cheer', held, ms: ROUND_ACT_MS }, now);
  stage.act(loser, { pose: 'sulk', held, ms: ROUND_ACT_MS }, now);
  const winnerChar = stage.charOf(winner);
  if (winnerChar) stage.say(winnerChar, Lines.pick(Lines.GAME.round, rng), now);
  gathering.until = now + ROUND_PAUSE_MS + between(rng, 7_000, 10_000);
  gathering.nextAt = now + NEXT_BEAT_AFTER_ROUND_MS;
}

/** One beat of the video game (best of 3, on the sofa) or the arcade (one match, standing). */
export function beatGame(stage: SocialStage, gathering: Gathering, now: number): void {
  const playing = players(gathering);
  if (endIfShort(gathering, playing, now)) return;
  if (now < gathering.until) return playRound(stage, gathering, playing, now);
  endRound(stage, gathering, playing, now);
}

const POINT_SHOUT_CHANCE = 0.6;
const POINT_SCORE_CALL_CHANCE = 0.5;
const PING_PONG_AUDIENCE_CHEER_CHANCE = 0.4;
const PING_PONG_AUDIENCE_SHOUT_CHANCE = 0.4;
const PING_PONG_AUDIENCE_CHEER_MS = 1_200;

/** The audience of the ping-pong cheers after a point (shouting the scorer's name now and then). */
function cheerPoint(stage: SocialStage, gathering: Gathering, scorer: Character | undefined, now: number): void {
  const rng = gathering.rng;
  for (const watcher of watchers(gathering)) {
    if (!(rng() < PING_PONG_AUDIENCE_CHEER_CHANCE)) continue;
    stage.act(watcher, { pose: 'cheer', ms: PING_PONG_AUDIENCE_CHEER_MS }, now);
    const fan = stage.charOf(watcher);
    if (fan && scorer && rng() < PING_PONG_AUDIENCE_SHOUT_CHANCE)
      stage.say(fan, Lines.pick(Lines.PINGPONG.cheer, rng, { nome: scorer.info.name }), now);
  }
}

/** One beat of the ping-pong: a point for someone, a shout from the scorer, cheers from the audience. */
export function beatPingPong(stage: SocialStage, gathering: Gathering, now: number): void {
  const rng = gathering.rng;
  const playing = players(gathering);
  if (endIfShort(gathering, playing, now)) return;
  gathering.nextAt = now + between(rng, 2_200, 3_800);
  const firstWins = firstPlayerWins(stage, gathering, playing);
  const index = firstWins ? 0 : 1;
  gathering.score[index]++;
  const scorer = playing[index];
  const other = playing[1 - index];
  if (gathering.score[index] >= (TARGET.pingpong ?? DEFAULT_PING_PONG_TARGET))
    return finishMatch(stage, { gathering, winner: scorer, loser: other }, now);
  const scorerChar = stage.charOf(scorer);
  if (scorerChar && rng() < POINT_SHOUT_CHANCE) {
    const call = `${gathering.score[index]} × ${gathering.score[1 - index]} 🏓`;
    stage.say(scorerChar, rng() < POINT_SCORE_CALL_CHANCE ? call : Lines.pick(Lines.PINGPONG.point, rng, {}, gathering.lastLine), now);
  }
  cheerPoint(stage, gathering, scorerChar, now);
}
