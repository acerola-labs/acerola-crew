// The script of rock-paper-scissors: a three-beat countdown ("jo-ken-po"), the reveal, then the result (a tie repeats, three ties
// are a stalemate; a win pays the bet, the loser grumbles, the audience laughs and a keen loser may ask for a rematch).
import type { Character } from '../../sim/character.module';
import { active, GESTURE_ICON, pickGesture, players, rpsResult, type Gathering, type Member } from '../gathering/gathering.module';
import * as Lines from '../lines.module';
import { settleMatch } from '../match-result.module';
import { hasTrait, personaFor } from '../persona.module';
import type { SocialStage } from '../stage.module';

/** The two players and the characters behind them. */
interface Duel {
  stage: SocialStage;
  gathering: Gathering;
  now: number;
  members: [Member, Member];
  chars: [Character, Character];
}

type DuelStep = (duel: Duel) => void;

const COUNTDOWN_LAST_STEP = 2;
const REVEAL_STEP = 3;
const RESULT_STEP = 4;
const COUNT_ACT_MS = 540;
const COUNT_SAY_MS = 700;
const REVEAL_MS = 2_200;
const REVEAL_PAUSE_MS = 1_500;
const TIE_ACT_MS = 1_000;
const TIE_PAUSE_MS = 1_400;
const STALEMATE_AT_TIES = 3;
const STALEMATE_LINGER_MS = 1_600;
const WIN_ACT_MS = 2_600;
const LOSER_LINE_DELAY_MS = 1_000;
const WATCHER_LINE_DELAY_MS = 600;
const WATCHER_LAUGH_MS = 1_600;
const REMATCH_LINE_DELAY_MS = 2_200;
const REMATCH_PAUSE_MS = 3_400;
const FINAL_LINGER_MS = 2_900;
const REMATCH_CHANCE = 0.6;
const MAX_REMATCHES = 1;
const ABANDONED_LINGER_MS = 1_000;

/** "Jo...", "Ken...", "Po!": everyone punches the air; the first count also gets the fist emoji. */
const countdown: DuelStep = ({ stage, gathering, now, members, chars }) => {
  for (const member of members) stage.act(member, { pose: 'rps', ms: COUNT_ACT_MS }, now);
  stage.say(chars[0], Lines.RPS.count[gathering.step], now, COUNT_SAY_MS);
  if (gathering.step === 0) for (const member of members) stage.emote(member, '✊', now);
  gathering.step++;
  gathering.nextAt = now + COUNT_ACT_MS;
};

/** Both show their hands (drawn from the personalities). */
const reveal: DuelStep = ({ stage, gathering, now, members, chars }) => {
  const first = pickGesture(gathering.rng, personaFor(chars[0].info.seed));
  const second = pickGesture(gathering.rng, personaFor(chars[1].info.seed));
  gathering.gestures = [first, second];
  stage.act(members[0], { pose: 'rps', held: first, ms: REVEAL_MS }, now);
  stage.act(members[1], { pose: 'rps', held: second, ms: REVEAL_MS }, now);
  chars[0].setIcon(GESTURE_ICON[first], REVEAL_MS, now);
  chars[1].setIcon(GESTURE_ICON[second], REVEAL_MS, now);
  gathering.step = RESULT_STEP;
  gathering.nextAt = now + REVEAL_PAUSE_MS;
};

/** A tie: laughter and another go, or a stalemate after three. */
function tie({ stage, gathering, now, members, chars }: Duel): void {
  const rng = gathering.rng;
  gathering.ties++;
  for (const member of members) stage.act(member, { pose: 'laugh', ms: TIE_ACT_MS }, now);
  if (gathering.ties >= STALEMATE_AT_TIES) {
    stage.say(chars[0], Lines.pick(Lines.RPS.stalemate, rng), now);
    gathering.phase = 'final';
    gathering.until = now + STALEMATE_LINGER_MS;
    return;
  }
  const speakerMember = members[gathering.ties % 2];
  stage.say(stage.charOf(speakerMember) ?? chars[0], Lines.pick(Lines.RPS.tie, rng), now);
  gathering.step = 0;
  gathering.nextAt = now + TIE_PAUSE_MS;
}

/** The loser's grumble and the audience's comment, a moment after the result. */
function reactToWin(duel: Duel, loser: Member): void {
  const { stage, gathering, now } = duel;
  const rng = gathering.rng;
  const loserChar = stage.charOf(loser)!;
  gathering.pending.push({ id: loserChar.id, at: now + LOSER_LINE_DELAY_MS, text: Lines.pick(Lines.RPS.lose, rng) });
  const watchers = active(gathering).filter((member) => member.role === 'watcher');
  for (const member of watchers) stage.act(member, { pose: 'laugh', ms: WATCHER_LAUGH_MS }, now);
  const watcherChar = watchers[0] ? stage.charOf(watchers[0]) : undefined;
  if (watcherChar) gathering.pending.push({ id: watcherChar.id, at: now + WATCHER_LINE_DELAY_MS, text: Lines.pick(Lines.RPS.watch, rng) });
}

/** A keen loser (competitive or a gambler) may ask for a rematch, with a bet no bigger than what both can pay. Returns whether it did. */
function maybeRematch(duel: Duel, winner: Member, loser: Member): boolean {
  const { stage, gathering, now } = duel;
  const wallets = stage.wallets;
  const loserPersona = personaFor(stage.charOf(loser)!.info.seed);
  const keen = hasTrait(loserPersona, 'competicao') || hasTrait(loserPersona, 'apostas');
  if (!(
    keen &&
    gathering.rematches < MAX_REMATCHES &&
    gathering.rng() < REMATCH_CHANCE &&
    (!gathering.bet || wallets.coins(loser.id) >= 1)
  ))
    return false;
  gathering.rematches++;
  gathering.bet = gathering.bet ? Math.min(gathering.bet, wallets.coins(loser.id), wallets.coins(winner.id)) : 0;
  gathering.pending.push({ id: loser.id, at: now + REMATCH_LINE_DELAY_MS, text: Lines.pick(Lines.RPS.rematch, gathering.rng) });
  gathering.step = 0;
  gathering.ties = 0;
  gathering.nextAt = now + REMATCH_PAUSE_MS;
  return true;
}

/** Someone won: they cheer (coin or trophy), the loser sulks, the bet is paid, and maybe there is a rematch. */
function win(duel: Duel, firstWon: boolean): void {
  const { stage, gathering, now, members, chars } = duel;
  const [winner, loser] = firstWon ? [members[0], members[1]] : [members[1], members[0]];
  const winnerChar = firstWon ? chars[0] : chars[1];
  stage.act(winner, { pose: 'cheer', ms: WIN_ACT_MS }, now);
  stage.act(loser, { pose: 'sulk', ms: WIN_ACT_MS }, now);
  winnerChar.setIcon(gathering.bet ? 'coin' : 'trophy', WIN_ACT_MS, now);
  stage.say(winnerChar, Lines.pick(gathering.bet ? Lines.RPS.win : Lines.RPS.winHonor, gathering.rng), now);
  reactToWin(duel, loser);
  settleMatch(stage, { gathering, winner, loser }, now);
  if (maybeRematch(duel, winner, loser)) return;
  gathering.phase = 'final';
  gathering.until = now + FINAL_LINGER_MS;
}

/** The outcome of the reveal: tie, or a winner. */
const result: DuelStep = (duel) => {
  const gestures = duel.gathering.gestures!;
  const outcome = rpsResult(gestures[0], gestures[1]);
  if (outcome === 0) return tie(duel);
  win(duel, outcome === 1);
};

/** Which beat of the duel the step counter is at. */
function stepOf(step: number): DuelStep | null {
  if (step <= COUNTDOWN_LAST_STEP) return countdown;
  if (step === REVEAL_STEP) return reveal;
  return step === RESULT_STEP ? result : null;
}

/** One beat of the rock-paper-scissors gathering. */
export function beatRps(stage: SocialStage, gathering: Gathering, now: number): void {
  const [first, second] = players(gathering);
  if (!second) {
    gathering.phase = 'final';
    gathering.until = now + ABANDONED_LINGER_MS;
    return;
  }
  const firstChar = stage.charOf(first);
  const secondChar = stage.charOf(second);
  if (!firstChar || !secondChar) return;
  stepOf(gathering.step)?.({ stage, gathering, now, members: [first, second], chars: [firstChar, secondChar] });
}
