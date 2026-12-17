// The script of the TV gathering: the nap of the sleepers in the second half, then the reactions to the program (football goals
// follow the match drawn on the screen; the soap opera has twists and kisses; the cartoon has jokes).
import type { Character } from '../../sim/character.module';
import { active, type Gathering, type Member, type Program } from '../gathering/gathering.module';
import * as Lines from '../lines.module';
import { hasTrait, personaFor } from '../persona.module';
import { between, randomOf } from '../random.util';
import type { Act, SocialStage } from '../stage.module';

/** What a program's reactions work with. */
interface TvMoment {
  stage: SocialStage;
  gathering: Gathering;
  now: number;
  /** The members who are not asleep. */
  awake: Member[];
  /** Who talks this beat (undefined = nobody can). */
  speaker: Character | undefined;
  /** The dice of this beat (0..1), shared by the branches of the program. */
  roll: number;
}

type ProgramReaction = (moment: TvMoment) => void;

const CHEER: Act = { pose: 'cheer', ms: 1_900 };
const SULK: Act = { pose: 'sulk', ms: 1_600 };
const LAUGH: Act = { pose: 'laugh', ms: 1_600 };
const ICON_MS = 1_600;
/** The sleepers doze off after this fraction of the program. */
const NAP_AFTER = 0.5;
const MIN_NAP_ICON_MS = 1_000;
const END_LINGER_MS = 1_400;
/** Extra time to let the goal sink in after it lands on screen. */
const GOAL_SETTLE_MS = 150;

/** Whoever talks says a line from the pool (avoiding the last one said when `avoidRepeat`). */
function speak(moment: TvMoment, pool: Lines.Pool, avoidRepeat = false): void {
  const { stage, gathering, now, speaker } = moment;
  if (speaker) stage.say(speaker, Lines.pick(pool, gathering.rng, {}, avoidRepeat ? gathering.lastLine : undefined), now);
}

function actAll(moment: TvMoment, action: Act): void {
  for (const member of moment.awake) moment.stage.act(member, action, moment.now);
}

/** Everyone but the speaker reacts with an emoji. */
function gasp(moment: TvMoment): void {
  for (const member of moment.awake) if (moment.stage.charOf(member) !== moment.speaker) moment.stage.emote(member, '😱', moment.now);
}

/** What the match on the screen is doing, when the art can say. */
type FootballLance = NonNullable<ReturnType<SocialStage['sim']['footballLance']>>;

/** Our team (right side) conceded: lament. */
function concede(moment: TvMoment, lance: FootballLance): void {
  moment.gathering.step = lance.lance;
  actAll(moment, SULK);
  speak(moment, Lines.TV.futebol.against);
}

/** Our team scored (or the dice say so when the art cannot tell): party, and the sporty ones get a star. */
function celebrate(moment: TvMoment, lance: FootballLance | null): void {
  if (lance) moment.gathering.step = lance.lance;
  actAll(moment, CHEER);
  speak(moment, Lines.TV.futebol.goal);
  for (const member of moment.awake) {
    const char = moment.stage.charOf(member);
    if (char && hasTrait(personaFor(char.info.seed), 'esporte')) char.setIcon('star', ICON_MS, moment.now);
  }
}

const GOAL_DICE = 0.25;
const NEAR_MISS_DICE = 0.3;
const FOOTBALL_TALK_DICE = 0.75;

/** Whether a goal lands on the screen now (each play is celebrated once); without a match on screen, the dice decide. */
function goalOnScreen(moment: TvMoment, lance: FootballLance | null): boolean {
  if (!lance) return moment.roll < GOAL_DICE;
  return lance.progress >= lance.goalAt && moment.gathering.step !== lance.lance;
}

/** The next beat comes right when the next goal lands. */
function aimNextBeatAtGoal(moment: TvMoment, lance: FootballLance): void {
  const { gathering, now } = moment;
  const untilGoal = (lance.goalAt - lance.progress + (lance.progress >= lance.goalAt ? 1 : 0)) * lance.period + GOAL_SETTLE_MS;
  gathering.nextAt = Math.min(gathering.nextAt, now + untilGoal);
}

/** No goal: a near miss, some chatter, or nothing. */
function noGoal(moment: TvMoment): void {
  if (moment.roll < NEAR_MISS_DICE) {
    speak(moment, Lines.TV.futebol.miss);
    return gasp(moment);
  }
  if (moment.speaker && moment.roll < FOOTBALL_TALK_DICE) speak(moment, Lines.TV.futebol.talk, true);
}

const footballReaction: ProgramReaction = (moment) => {
  // the goal on the screen (each play): ours (right) = party; theirs = lament
  const lance = moment.stage.sim.footballLance(moment.now);
  const goal = goalOnScreen(moment, lance);
  if (lance) aimNextBeatAtGoal(moment, lance);
  if (!goal) return noGoal(moment);
  if (lance && !lance.right) return concede(moment, lance);
  celebrate(moment, lance);
};

const TWIST_DICE = 0.3;
const LOVE_DICE = 0.5;

const soapOperaReaction: ProgramReaction = (moment) => {
  const { stage, awake, now, roll } = moment;
  if (roll < TWIST_DICE) {
    speak(moment, Lines.TV.novela.twist);
    return gasp(moment);
  }
  if (roll < LOVE_DICE) {
    speak(moment, Lines.TV.novela.love);
    for (const member of awake) stage.charOf(member)?.setIcon('heart', ICON_MS, now);
    return;
  }
  speak(moment, Lines.TV.novela.talk, true);
};

const FUNNY_DICE = 0.45;

const cartoonReaction: ProgramReaction = (moment) => {
  if (moment.roll < FUNNY_DICE) {
    actAll(moment, LAUGH);
    return speak(moment, Lines.TV.desenho.funny);
  }
  speak(moment, Lines.TV.desenho.talk, true);
};

const REACTIONS: Readonly<Record<Program, ProgramReaction>> = {
  futebol: footballReaction,
  novela: soapOperaReaction,
  desenho: cartoonReaction,
};

/** The sleepers (the "naps" trait) doze off on the sofa in the second half. */
function letSleepersNap(stage: SocialStage, gathering: Gathering, now: number): void {
  for (const member of active(gathering)) {
    const char = stage.charOf(member);
    const secondHalf = now - gathering.startAt > (gathering.until - gathering.startAt) * NAP_AFTER;
    if (!char || member.pose === 'sleep' || !hasTrait(personaFor(char.info.seed), 'sonecas') || !secondHalf) continue;
    member.pose = 'sleep';
    member.held = 'none';
    char.setIcon('zzz', Math.max(MIN_NAP_ICON_MS, gathering.until - now), now);
  }
}

/** The program is over: someone says goodbye and the gathering winds down. */
function endProgram(stage: SocialStage, gathering: Gathering, now: number): void {
  const char = stage.charOf(randomOf(active(gathering), gathering.rng));
  if (char) stage.say(char, Lines.pick(Lines.TV.end, gathering.rng), now);
  gathering.phase = 'final';
  gathering.until = now + END_LINGER_MS;
}

/** One beat of the TV gathering. */
export function beatTv(stage: SocialStage, gathering: Gathering, now: number): void {
  const rng = gathering.rng;
  if (now >= gathering.until) return endProgram(stage, gathering, now);
  gathering.nextAt = now + between(rng, 3_500, 6_500);
  letSleepersNap(stage, gathering, now);
  const awake = active(gathering).filter((member) => member.pose !== 'sleep');
  if (!awake.length) return;
  const speaker = stage.charOf(randomOf(awake, rng));
  const roll = rng();
  REACTIONS[gathering.program ?? 'desenho']({ stage, gathering, now, awake, speaker, roll });
}
