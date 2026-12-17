// The end of a match: the winner celebrates, the loser sulks, the bet is paid, the score is recorded and the feed is told.
import type { HeldItem } from '../../art/api.type';
import { tr } from '../../../../shared/i18n.module';
import { active, KINDS, type GatherKind, type Gathering, type Member } from './gathering/gathering.module';
import * as Lines from './lines.module';
import { COIN_COLOR, LOSS_COLOR, MATCH_WHAT } from './social.config';
import type { SocialStage } from './stage.module';

/** What each game's players hold while celebrating or sulking. */
const MATCH_HELD: Partial<Record<GatherKind, HeldItem>> = { videogame: 'controller', pingpong: 'paddle' };

/** Games whose final score shows in the feed. */
const SCORED_KINDS: ReadonlySet<GatherKind> = new Set<GatherKind>(['pingpong', 'videogame']);

const CELEBRATION_MS = 3_000;
const LOSER_LINE_DELAY_MS = 1_000;
const AUDIENCE_REACTION_MS = 1_800;
const AFTERMATH_MS = 3_400;
const TROPHY_MS = 3_000;

/** Who won and who lost, in which gathering. */
export interface MatchOutcome {
  gathering: Gathering;
  winner: Member;
  loser: Member;
}

/** Pays the bet (when there is one) and floats the amounts over the heads. Returns what changed hands. */
function payBet(stage: SocialStage, { gathering, winner, loser }: MatchOutcome, now: number): number {
  const winnerChar = stage.charOf(winner);
  const loserChar = stage.charOf(loser);
  if (!winnerChar || !loserChar || !gathering.bet) return 0;
  const what = MATCH_WHAT[gathering.kind] ?? tr('na aposta');
  const paid = stage.wallets.transfer(loser.id, winner.id, gathering.bet, KINDS[gathering.kind].emoji, what, now);
  if (!paid) return 0;
  stage.float(winnerChar, `+🪙${paid}`, COIN_COLOR, now);
  stage.float(loserChar, `−🪙${paid}`, LOSS_COLOR, now);
  stage.sim.pushEffect({ kind: 'coins', charId: loserChar.id, toId: winnerChar.id, at: now });
  return paid;
}

/** The text of the feed event: who won what from whom, with the score when the game has one. */
function resultText(gathering: Gathering, loserName: string, paid: number): string {
  const what = MATCH_WHAT[gathering.kind] ?? tr('na aposta');
  const score = SCORED_KINDS.has(gathering.kind) ? tr(' ({0} a {1})', [Math.max(...gathering.score), Math.min(...gathering.score)]) : '';
  return paid ? tr('ganhou 🪙{0} de {1} {2}{3}', [paid, loserName, what, score]) : tr('venceu {0} {1}{2}', [loserName, what, score]);
}

/** Pays the bet (if any), records the score and tells the interface. */
export function settleMatch(stage: SocialStage, outcome: MatchOutcome, now: number): void {
  const { gathering, winner, loser } = outcome;
  const winnerChar = stage.charOf(winner);
  const loserChar = stage.charOf(loser);
  if (!winnerChar || !loserChar) return;
  stage.wallets.recordMatch(winner.id, loser.id);
  const paid = payBet(stage, outcome, now);
  stage.announce(
    gathering,
    { icon: KINDS[gathering.kind].emoji, agentId: winnerChar.id, text: resultText(gathering, loserChar.info.name, paid) },
    now,
  );
}

/** End of a match: celebration, trophy, the bet paid, the score recorded. */
export function finishMatch(stage: SocialStage, outcome: MatchOutcome, now: number): void {
  const { gathering, winner, loser } = outcome;
  const rng = gathering.rng;
  const winnerChar = stage.charOf(winner);
  const loserChar = stage.charOf(loser);
  gathering.winner = winner.id;
  gathering.loser = loser.id;
  const held = MATCH_HELD[gathering.kind] ?? 'none';
  stage.act(winner, { pose: 'cheer', held, ms: CELEBRATION_MS }, now);
  stage.act(loser, { pose: 'sulk', held: held === 'paddle' ? 'none' : held, ms: CELEBRATION_MS }, now);
  winnerChar?.setIcon('trophy', TROPHY_MS, now);
  const [scoreFirst, scoreSecond] = gathering.score;
  if (winnerChar) {
    const line =
      gathering.kind === 'pingpong'
        ? Lines.pick(Lines.PINGPONG.final, rng, { a: Math.max(scoreFirst, scoreSecond), b: Math.min(scoreFirst, scoreSecond) })
        : Lines.pick(Lines.GAME.round, rng);
    stage.say(winnerChar, line, now);
  }
  if (loserChar) gathering.pending.push({ id: loserChar.id, at: now + LOSER_LINE_DELAY_MS, text: Lines.pick(Lines.RPS.lose, rng) });
  for (const member of active(gathering))
    if (member.role === 'watcher') stage.act(member, { pose: rng() < 0.5 ? 'cheer' : 'laugh', ms: AUDIENCE_REACTION_MS }, now);
  settleMatch(stage, outcome, now);
  gathering.phase = 'final';
  gathering.until = now + AFTERMATH_MS;
}
