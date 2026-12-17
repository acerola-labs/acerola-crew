// Gatherings (group activities of idle characters): types and PURE rules, namely the choice of the activity by personality,
// bets, rock-paper-scissors and who wins a match. The script of each gathering (who talks, celebrates, pays) lives in the
// beat modules next to social.module.ts.
import type { Dir, HeldItem, Pose } from '../../../art/api.type';
import { hasTrait, type Bond, type Persona, type TraitId } from '../persona.module';
import { tr } from '../../../../../shared/i18n.module';

/** The kinds of gathering. */
export type GatherKind = 'tv' | 'videogame' | 'arcade' | 'pingpong' | 'kitchen' | 'talk' | 'rps' | 'mirror';
/** What a member does in the gathering. */
export type Role = 'player' | 'watcher' | 'talker';
/** What the TV shows. */
export type Program = 'futebol' | 'novela' | 'desenho';
/** A rock-paper-scissors hand. */
export type Gesture = 'rock' | 'paper' | 'scissors';

/** TV program -> seed of drawScreen('show') (art contract: seed % 3). */
export const PROGRAM_SEED: Readonly<Record<Program, number>> = { futebol: 0, novela: 1, desenho: 2 };

/** What a kind of gathering needs and how the interface names it. */
export interface KindInfo {
  /** "Vendo TV", for the interface ("Vendo TV com Rafaela"). */
  label: string;
  emoji: string;
  /** Minimum number of participants for the gathering to happen. */
  min: number;
  /** Maximum (players + audience). */
  max: number;
  /** Alone also counts (only for the idle; whoever waits for a shell only joins groups). */
  solo?: boolean;
  /** Game with a winner (may have a bet). */
  match?: boolean;
}

/** Every kind of gathering with its label, emoji and size. */
export const KINDS: Readonly<Record<GatherKind, KindInfo>> = {
  tv: { label: tr('Vendo TV'), emoji: '📺', min: 2, max: 5 },
  videogame: { label: tr('Jogando videogame'), emoji: '🎮', min: 2, max: 5, match: true },
  arcade: { label: tr('Duelo no fliperama'), emoji: '👾', min: 2, max: 2, match: true },
  pingpong: { label: tr('Jogando pingue-pongue'), emoji: '🏓', min: 2, max: 4, match: true },
  kitchen: { label: tr('Papo na copa'), emoji: '☕', min: 2, max: 4 },
  talk: { label: tr('Conversando'), emoji: '💬', min: 2, max: 2 },
  rps: { label: tr('Jokenpô'), emoji: '✊', min: 2, max: 4, match: true },
  mirror: { label: tr('Se arrumando no espelho'), emoji: '💄', min: 1, max: 2, solo: true },
};

/** One participant of a gathering. */
export interface Member {
  id: string;
  role: Role;
  /** Spot reserved by the gathering (seat, use point, audience point) or null (standing on a tile). */
  spot: string | null;
  /** Standing without a spot (rock-paper-scissors audience). */
  tile?: { x: number; y: number; dir: Dir };
  arrived: boolean;
  left: boolean;
  /** Joined when the gathering was already formed (or forming): nobody waits for them to start. */
  late?: boolean;
  /** Base pose while taking part. */
  pose: Pose;
  held: HeldItem;
  /** Short action on top of the base pose (cheer, laugh, gesture...). */
  actPose: Pose | null;
  actHeld: HeldItem;
  actUntil: number;
  /** What they hold when going back to the desk (the pantry coffee). */
  carry: 'none' | 'coffee' | 'water';
}

/** A gathering in progress, with everything its script needs. */
export interface Gathering {
  id: number;
  kind: GatherKind;
  host: string;
  members: Member[];
  /** gather: going to the places; run: happening; final: celebration/farewell; ended: over. */
  phase: 'gather' | 'run' | 'final' | 'ended';
  createdAt: number;
  startAt: number;
  /** Expected end (activities without a score). */
  until: number;
  /** Next beat of the script. */
  nextAt: number;
  /** Beat counter (free use by each script). */
  step: number;
  seed: number;
  rng: () => number;
  program: Program | null;
  /** Coins at stake (0 = honor only). */
  bet: number;
  /** Score [player 0, player 1]. */
  score: [number, number];
  gestures: [Gesture, Gesture] | null;
  ties: number;
  rematches: number;
  winner: string | null;
  loser: string | null;
  /** Spots reserved by the gathering (owner `g:<id>`), given back when it ends. */
  pool: string[];
  lastLine: string | null;
  lastSpeaker: string | null;
  /** Scheduled lines (e.g. the "let's go!" of whoever was invited, a little after the invitation). */
  pending: { id: string; at: number; text: string }[];
}

/** The tag a gathering reserves its spots with. */
export function ownerTag(gathering: Pick<Gathering, 'id'>): string {
  return `g:${gathering.id}`;
}

/** The players still in the gathering. */
export function players(gathering: Gathering): Member[] {
  return gathering.members.filter((member) => member.role === 'player' && !member.left);
}

/** Everyone still in the gathering. */
export function active(gathering: Gathering): Member[] {
  return gathering.members.filter((member) => !member.left);
}

/** Base wish for each kind of gathering. */
const BASE: Readonly<Record<GatherKind, number>> = {
  tv: 10,
  videogame: 9,
  arcade: 5,
  pingpong: 9,
  kitchen: 12,
  talk: 8,
  rps: 8,
  mirror: 2,
};

/** How much each trait multiplies the wish for each gathering. */
const TRAIT_MULTIPLIER: Partial<Record<TraitId, Partial<Record<GatherKind, number>>>> = {
  series: { tv: 3 },
  games: { videogame: 3, arcade: 2.5 },
  esporte: { pingpong: 3, tv: 1.3 },
  competicao: { pingpong: 1.8, videogame: 1.8, rps: 1.8, arcade: 1.5 },
  apostas: { rps: 3.5 },
  fofoca: { kitchen: 2.5, talk: 1.8 },
  cafeina: { kitchen: 2.2 },
  piadas: { kitchen: 1.5, talk: 1.5 },
  vaidade: { mirror: 5 },
  timidez: { talk: 0.6, kitchen: 0.7, rps: 0.6, pingpong: 0.7, videogame: 0.8 },
  sonecas: { tv: 1.5, pingpong: 0.6 },
  economia: { rps: 0.4 },
  calma: { talk: 1.3, kitchen: 1.2, rps: 0.5, pingpong: 0.7 },
  leitura: { tv: 0.8 },
};

/** How much this persona wants this kind of gathering. */
export function kindWeight(kind: GatherKind, persona: Persona): number {
  let weight = BASE[kind];
  for (const trait of persona.traits) weight *= TRAIT_MULTIPLIER[trait]?.[kind] ?? 1;
  return weight;
}

/** Weighted draw among the gatherings possible now (`available[kind]` true). */
export function pickKind(rng: () => number, persona: Persona, available: Partial<Record<GatherKind, boolean>>): GatherKind | null {
  const kinds = (Object.keys(BASE) as GatherKind[]).filter((kind) => available[kind]);
  let total = 0;
  for (const kind of kinds) total += kindWeight(kind, persona);
  if (total <= 0) return null;
  let remaining = rng() * total;
  for (const kind of kinds) {
    remaining -= kindWeight(kind, persona);
    if (remaining < 0) return kind;
  }
  return kinds[kinds.length - 1] ?? null;
}

const FRIENDSHIP_PARTNER_BONUS = 1.2;
const RIVALRY_MATCH_BONUS = 1.6;
const RIVALRY_OTHER_PENALTY = -0.8;
const PARTNER_CHANCE_SPREAD = 1.2;

/**
 * Score of a colleague as a partner in a gathering: affinity with the activity, bond (friendship pulls toward any gathering;
 * rivalry toward the games) and a bit of chance.
 */
export function partnerScore(kind: GatherKind, persona: Persona, bond: Bond | null, rng: () => number): number {
  let score = kindWeight(kind, persona) / BASE[kind] + persona.sociability;
  if (bond === 'amizade') score += FRIENDSHIP_PARTNER_BONUS;
  if (bond === 'rivalidade') score += KINDS[kind].match ? RIVALRY_MATCH_BONUS : RIVALRY_OTHER_PENALTY;
  return score + rng() * PARTNER_CHANCE_SPREAD;
}

/** The TV program, by the taste of whoever turns it on. */
export function pickProgram(rng: () => number, persona: Persona): Program {
  if (hasTrait(persona, 'esporte') && rng() < 0.7) return 'futebol';
  if (hasTrait(persona, 'series') && rng() < 0.6) return 'novela';
  const roll = rng();
  return roll < 0.4 ? 'futebol' : roll < 0.75 ? 'novela' : 'desenho';
}

/** Ceiling of a bet. */
export const MAX_BET = 50;

const RPS_BASE_STAKE = 10;
const RPS_GAMBLER_STAKE = 20;
const RPS_COMPETITIVE_EXTRA = 5;
const STINGY_STAKE = 5;
const RIVAL_MATCH_STAKE = 15;
const FRIENDLY_MATCH_STAKE = 10;
/** Chance that a keen pair still plays a match for honor only. */
const KEEN_PLAYS_FOR_HONOR = 0.3;
/** Chance that a competitive player talks a non-keen pair into a bet. */
const COMPETITIVE_PERSUASION = 0.35;

/** Stake of a rock-paper-scissors: always something when both have coins. */
function rpsStake(first: Persona, second: Persona): number {
  let stake = RPS_BASE_STAKE;
  if (hasTrait(first, 'apostas') || hasTrait(second, 'apostas')) stake = RPS_GAMBLER_STAKE;
  if (hasTrait(first, 'competicao')) stake += RPS_COMPETITIVE_EXTRA;
  return stake;
}

/** Stake of a match, or 0 when this pair plays for honor only (the rng is consumed in this order). */
function matchStake(first: Persona, second: Persona, bond: Bond | null, rng: () => number): number {
  const keen = bond === 'rivalidade' || hasTrait(first, 'apostas') || hasTrait(second, 'apostas');
  if (!keen && !(hasTrait(first, 'competicao') && rng() < COMPETITIVE_PERSUASION)) return 0;
  if (keen && rng() < KEEN_PLAYS_FOR_HONOR) return 0;
  return bond === 'rivalidade' ? RIVAL_MATCH_STAKE : FRIENDLY_MATCH_STAKE;
}

/**
 * Value at stake (0 = honor only). Rock-paper-scissors is always worth something when both have coins; matches only between
 * rivals or with a "gambler" in the gathering.
 */
// quality-allow: positional signature is public API (the pure-rules tests call it that way)
export function betFor(
  kind: GatherKind,
  first: Persona,
  second: Persona,
  coinsFirst: number,
  coinsSecond: number,
  bond: Bond | null,
  rng: () => number,
): number {
  const cap = Math.min(coinsFirst, coinsSecond, MAX_BET);
  if (cap < 1) return 0;
  let stake: number;
  if (kind === 'rps') stake = rpsStake(first, second);
  else if (KINDS[kind].match) stake = matchStake(first, second, bond, rng);
  else return 0;
  if (stake === 0) return 0;
  if (hasTrait(first, 'economia') || hasTrait(second, 'economia')) stake = STINGY_STAKE;
  return Math.max(1, Math.min(cap, stake));
}

/** What each hand beats. */
const BEATS: Readonly<Record<Gesture, Gesture>> = { rock: 'scissors', scissors: 'paper', paper: 'rock' };

/** Who wins at rock-paper-scissors: 0 a tie, 1 the first, 2 the second. */
export function rpsResult(first: Gesture, second: Gesture): 0 | 1 | 2 {
  if (first === second) return 0;
  return BEATS[first] === second ? 1 : 2;
}

/** The three hands. */
export const GESTURES: readonly Gesture[] = ['rock', 'paper', 'scissors'];

/** The chosen hand (the "competition" type has a soft spot for rock). */
export function pickGesture(rng: () => number, persona: Persona): Gesture {
  if (hasTrait(persona, 'competicao') && rng() < 0.2) return 'rock';
  return GESTURES[Math.floor(rng() * 3) % 3];
}

/** Probability that A wins a point/round against B, by skill (0.15 to 0.85). */
export function winChance(skillA: number, skillB: number): number {
  return Math.max(0.15, Math.min(0.85, 0.5 + (skillA - skillB) * 0.6));
}

/** Points needed to win each game. */
export const TARGET: Readonly<Partial<Record<GatherKind, number>>> = { pingpong: 5, videogame: 2, arcade: 1 };

/** Icon of each hand above the head (art contract). */
export const GESTURE_ICON = { rock: 'hand_rock', paper: 'hand_paper', scissors: 'hand_scissors' } as const;
/** Emoji of each hand. */
export const GESTURE_EMOJI: Readonly<Record<Gesture, string>> = { rock: '✊', paper: '✋', scissors: '✌️' };
