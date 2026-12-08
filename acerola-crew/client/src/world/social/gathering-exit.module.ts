// Leaving a gathering before it ends (work called, the agent left): the others carry on, win by walkover or the gathering folds.
import { tr } from '../../../../shared/i18n.module';
import type { Character } from '../sim/character.module';
import { active, KINDS, players, type Gathering, type Member } from './gathering.module';
import { endGathering } from './gathering-flow.module';
import * as Lines from './lines.module';
import type { SocialStage } from './social-stage.module';

const WALKOVER_CHEER_MS = 1_600;
const WALKOVER_LINGER_MS = 1_800;
const THINNED_OUT_LINGER_MS = 4_000;
const THINNED_OUT_FINAL_MS = 1_200;

/** People a gathering needs while still gathering (a game needs both players). */
function quorumWhileGathering(gathering: Gathering): number {
  if (KINDS[gathering.kind].match) return 2;
  return gathering.kind === 'mirror' ? 1 : KINDS[gathering.kind].min;
}

/** A player left a running game: the other wins by walkover. */
function walkover(stage: SocialStage, gathering: Gathering, now: number): void {
  const other = players(gathering)[0];
  const char = other ? stage.sim.chars.get(other.id) : undefined;
  if (other && char) {
    stage.say(char, tr('Ganhei por W.O.! 😎'), now);
    stage.act(other, { pose: 'cheer', ms: WALKOVER_CHEER_MS }, now);
  }
  gathering.phase = 'final';
  gathering.until = now + WALKOVER_LINGER_MS;
}

/** Whether too few people are left for a running gathering of this kind to make sense. */
function tooFewLeft(gathering: Gathering, remaining: number): boolean {
  const min = Math.max(1, KINDS[gathering.kind].min);
  return remaining < min || (gathering.kind !== 'tv' && remaining < 2 && gathering.kind !== 'mirror');
}

/** A member left a running gathering that is not a game with two players: it may wind down. */
function windDownIfThin(gathering: Gathering, remaining: number, now: number): void {
  if (!tooFewLeft(gathering, remaining)) return;
  gathering.until = Math.min(gathering.until || now + THINNED_OUT_LINGER_MS, now + THINNED_OUT_LINGER_MS);
  if (gathering.kind === 'tv') return;
  gathering.phase = 'final';
  gathering.until = now + THINNED_OUT_FINAL_MS;
}

/** Still on the way to the places: without a quorum the gathering is called off. */
function leaveWhileGathering(stage: SocialStage, gathering: Gathering, remaining: number): void {
  const left = KINDS[gathering.kind].match ? players(gathering).length : remaining;
  if (left < quorumWhileGathering(gathering)) endGathering(stage, gathering);
}

/** A member left a running gathering. */
function leaveWhileRunning(stage: SocialStage, gathering: Gathering, leaver: Member, now: number): void {
  if (KINDS[gathering.kind].match && leaver.role === 'player') return walkover(stage, gathering, now);
  windDownIfThin(gathering, active(gathering).length, now);
}

/** The plan of `char` was discarded (work called, left...): leaves the gathering. */
export function leaveGathering(stage: SocialStage, char: Character, now: number): void {
  const gathering = char.gathering;
  char.gathering = null;
  if (!gathering || gathering.phase === 'ended') return;
  const member: Member | undefined = gathering.members.find((candidate) => candidate.id === char.id);
  if (!member || member.left) return;
  member.left = true;
  gathering.pending = gathering.pending.filter((line) => line.id !== char.id);
  const remaining = active(gathering).length;
  if (!remaining) return endGathering(stage, gathering);
  if (gathering.phase === 'gather') return leaveWhileGathering(stage, gathering, remaining);
  if (gathering.phase === 'run') leaveWhileRunning(stage, gathering, member, now);
}

/** Leaving the gathering because work called (or the shell finished): tells the others. */
export function announceDeparture(stage: SocialStage, char: Character, previousMode: string, now: number): void {
  if (!char.gathering) return;
  stage.say(char, Lines.pick(previousMode === 'shell' ? Lines.SHELL_DONE : Lines.CALLED, char.rng), now);
}
