// Joining a gathering that is already going on (TV, audience of a game, pantry chat): which one a character likes best, and the
// arrival itself. The rng is consumed once per candidate gathering, in the order of the set.
import { tr } from '../../../../shared/i18n.module';
import type { Character } from '../sim/character.module';
import { active, KINDS, type GatherKind, type Gathering, type Role } from './gathering.module';
import { dispatchMember } from './gathering-dispatch.module';
import { basePose } from './gathering-flow.module';
import { createMember } from './gathering-start.module';
import { bondBetween, hasTrait, type Persona } from './persona.module';
import { isOpenKind, openSpotFor, standNear } from './seating.module';
import type { SocialStage } from './social-stage.module';

/** How much a persona likes each kind of gathering to join (kinds not listed: competitive, sporty and gamer types like them). */
const INTEREST: Partial<Record<GatherKind, (persona: Persona) => number>> = {
  tv: (persona) => (hasTrait(persona, 'series') ? 3 : 1.4),
  kitchen: (persona) => (hasTrait(persona, 'fofoca') || hasTrait(persona, 'cafeina') ? 2.5 : 1),
};

function defaultInterest(persona: Persona): number {
  return hasTrait(persona, 'competicao') || hasTrait(persona, 'esporte') || hasTrait(persona, 'games') ? 2 : 1;
}

const MATCH_BASE_APPEAL = 0.8;
const FRIEND_PRESENT_BONUS = 0.8;
/** The random factor of the appeal runs from this... */
const APPEAL_FLOOR = 0.6;
/** ...for this much. */
const APPEAL_SPREAD = 0.8;

/** Whether this character could join the gathering at all (running or forming, open to latecomers, with room). */
function canBeJoined(stage: SocialStage, gathering: Gathering, char: Character): boolean {
  if (gathering.phase !== 'run' && gathering.phase !== 'gather') return false;
  if (!isOpenKind(gathering.kind) || active(gathering).length >= KINDS[gathering.kind].max) return false;
  return openSpotFor(stage, gathering, char) !== undefined;
}

/** How much a friend in the gathering adds to its appeal. */
function friendsBonus(stage: SocialStage, gathering: Gathering, char: Character): number {
  let bonus = 0;
  for (const member of active(gathering)) {
    const other = stage.charOf(member);
    if (other && bondBetween(char.info.seed, other.info.seed) === 'amizade') bonus += FRIEND_PRESENT_BONUS;
  }
  return bonus;
}

/** How appealing a gathering is to this character (0 = cannot join). Draws once when the gathering can be joined. */
function appealOf(stage: SocialStage, gathering: Gathering, char: Character, persona: Persona): number {
  if (!canBeJoined(stage, gathering, char)) return 0;
  let appeal = KINDS[gathering.kind].match ? MATCH_BASE_APPEAL : 1;
  appeal *= (INTEREST[gathering.kind] ?? defaultInterest)(persona);
  appeal += friendsBonus(stage, gathering, char);
  return appeal * (APPEAL_FLOOR + char.rng() * APPEAL_SPREAD);
}

/** A gathering in progress that takes one more (TV, game audience, pantry chat), by the taste of `char`. */
export function joinable(stage: SocialStage, char: Character, persona: Persona): Gathering | null {
  let best: Gathering | null = null;
  let bestAppeal = 0;
  for (const gathering of stage.gatherings) {
    const appeal = appealOf(stage, gathering, char, persona);
    if (appeal > bestAppeal) {
      bestAppeal = appeal;
      best = gathering;
    }
  }
  return best;
}

/** The role of a latecomer. */
function lateRole(kind: GatherKind): Role {
  if (kind === 'kitchen') return 'talker';
  return KINDS[kind].match ? 'watcher' : 'player';
}

/** What the latecomer says on arriving (the default is the one for the games). */
const ARRIVAL_LINE: Partial<Record<GatherKind, () => string>> = {
  tv: () => tr('Posso ver junto? 📺'),
  kitchen: () => tr('Tem lugar pra mais um? ☕'),
};

/** `char` joins the gathering that is going on. False = there is no room after all. */
export function joinGathering(stage: SocialStage, gathering: Gathering, char: Character, now: number): boolean {
  const spot = openSpotFor(stage, gathering, char);
  if (spot === undefined) return false;
  const member = createMember(char, lateRole(gathering.kind), spot);
  member.late = true;
  if (!spot) {
    const tile = standNear(stage, gathering, char);
    if (!tile) return false;
    member.tile = tile;
  }
  // arriving when the gathering is already going: the gathering's pose from the start
  if (gathering.phase === 'run') basePose(stage, gathering, member);
  gathering.members.push(member);
  dispatchMember(stage, { gathering, member, char, now });
  stage.say(char, (ARRIVAL_LINE[gathering.kind] ?? (() => tr('Quem tá ganhando?')))(), now);
  return true;
}
