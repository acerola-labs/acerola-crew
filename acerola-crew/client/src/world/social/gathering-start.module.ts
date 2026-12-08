// Forming a gathering: who may take part, how many guests the host wants, who is chosen, which seats are reserved and how the
// members are placed. The order in which the rng is consumed (partner scores, sleepy guests, the TV program, the bet) is part of
// the behaviour and must not change.
import { mulberry32 } from '../../../../shared/hash.util';
import type { SpotDef } from '../layout/types.type';
import type { Character } from '../sim/character.module';
import type { Sim } from '../sim/sim.module';
import {
  betFor,
  KINDS,
  ownerTag,
  partnerScore,
  pickProgram,
  type GatherKind,
  type Gathering,
  type Member,
  type Role,
} from './gathering.module';
import { dispatchMember } from './gathering-dispatch.module';
import { inviteGuests } from './gathering-invite.module';
import { bondBetween, hasTrait, personaFor } from './persona.module';
import { planSeats, standNear, type SeatPlan } from './seating.module';
import { SHELL_SOCIAL_MIN_MS } from './social.config';
import type { SocialStage } from './social-stage.module';

/** Everything needed to start a gathering. */
export interface StartRequest {
  kind: GatherKind;
  host: Character;
  /** Colleagues who may be invited. */
  candidates: Character[];
  now: number;
  /** The host is waiting for a shell: nothing alone. */
  groupOnly: boolean;
  /** Number of guests to invite, instead of the usual draw (debugging). */
  wantOverride?: number;
  /** Debugging: nobody is left out for being asleep. */
  forced?: boolean;
}

/** Chance of one more guest at the start, for the games that have an audience. */
const AUDIENCE_AT_START_CHANCE = 0.3;
/** Chance that a long-idle guest does not wake up for the invitation. */
const SLEEPY_ACCEPTS_CHANCE = 0.35;
/** Chance that the host invites someone to the mirror when they are vain. */
const VAIN_COMPANY_CHANCE = 0.5;
/** Score penalty for a guest who has been idle for long (they are probably asleep). */
const LONG_IDLE_PENALTY = 1.5;
/** Score penalty for a guest who is not vain, at the mirror. */
const NOT_VAIN_PENALTY = 2;
/** Mixing constants that make the seed and the rng of a gathering differ from each other. */
const SEED_MIX = 0x9e3779b1;
const RNG_MIX = 0x85ebca6b;

const AUDIENCE_KINDS: ReadonlySet<GatherKind> = new Set<GatherKind>(['pingpong', 'videogame', 'rps']);

/** Each reason that keeps a character from joining a gathering. */
const JOIN_BLOCKERS: readonly ((char: Character, now: number) => boolean)[] = [
  (char) => !!(char.gone || char.leaving || char.arriving || char.inside || char.gathering),
  (char) => char.mode !== 'idle' && char.mode !== 'shell',
  (char) => !!char.step || char.queue.length > 0,
  (char) => !char.homeSpot || char.atSpot !== char.homeSpot,
  (char, now) => now < char.reactUntil,
  (char, now) => char.mode === 'shell' && (!char.shellSince || now - char.shellSince < SHELL_SOCIAL_MIN_MS),
];

/**
 * Whether the character may join a gathering now: idle (or waiting for a shell for SHELL_SOCIAL_MIN_MS), seated at their own desk,
 * with nothing planned. Whoever is napping because they are so idle can be woken up by an invitation.
 */
export function canJoin(char: Character, now: number): boolean {
  return !JOIN_BLOCKERS.some((blocked) => blocked(char, now));
}

/** Colleagues who could join a gathering with `char` now. */
export function candidatesFor(sim: Sim, char: Character, now: number): Character[] {
  return [...sim.chars.values()].filter((other) => other !== char && canJoin(other, now));
}

/** A new member, not yet arrived. */
export function createMember(char: Character, role: Role, spot: SpotDef | null): Member {
  return {
    id: char.id,
    role,
    spot: spot?.id ?? null,
    arrived: false,
    left: false,
    pose: 'stand',
    held: 'none',
    actPose: null,
    actHeld: 'none',
    actUntil: 0,
    carry: 'none',
  };
}

/** How many guests the host wants, by kind of gathering (kinds not listed take the minimum). */
const WANTED_GUESTS: Partial<Record<GatherKind, (request: StartRequest) => number>> = {
  tv: (request) => 1 + Math.floor(request.host.rng() * 3),
  kitchen: (request) => 1 + Math.floor(request.host.rng() * 2.4),
  mirror: (request) => {
    if (request.groupOnly) return 1;
    const someoneVain = request.candidates.some((char) => hasTrait(personaFor(char.info.seed), 'vaidade'));
    return someoneVain && request.host.rng() < VAIN_COMPANY_CHANCE ? 1 : 0;
  },
};

function wantedGuests(request: StartRequest): number {
  const { kind, host, candidates, wantOverride } = request;
  const info = KINDS[kind];
  let want = wantOverride ?? WANTED_GUESTS[kind]?.(request) ?? info.min - 1;
  // audience from the start, sometimes
  if (wantOverride === undefined && AUDIENCE_KINDS.has(kind) && host.rng() < AUDIENCE_AT_START_CHANCE) want++;
  return Math.max(0, Math.min(want, candidates.length, info.max - 1));
}

/** The candidates from best to worst partner for the host (draws once per candidate). */
function rankPartners(stage: SocialStage, request: StartRequest): Character[] {
  const { kind, host, candidates, now } = request;
  return candidates
    .map((char) => {
      const persona = personaFor(char.info.seed);
      let score = partnerScore(kind, persona, bondBetween(host.info.seed, char.info.seed), host.rng);
      if (stage.sim.longIdle(char, now)) score -= LONG_IDLE_PENALTY;
      if (kind === 'mirror' && !hasTrait(persona, 'vaidade')) score -= NOT_VAIN_PENALTY;
      return { char, score };
    })
    .sort((first, second) => second.score - first.score)
    .map((ranked) => ranked.char);
}

/** The guests who actually come: sleepers (idle for long) sometimes do not wake up for the invitation. */
function chooseGuests(stage: SocialStage, request: StartRequest): Character[] {
  const { kind, host, now, forced } = request;
  const minGuests = KINDS[kind].min - 1;
  const want = wantedGuests(request);
  const chosen = rankPartners(stage, request).slice(0, want);
  if (forced) return chosen;
  return chosen.filter((char, index) => index < minGuests || !stage.sim.longIdle(char, now) || host.rng() < SLEEPY_ACCEPTS_CHANCE);
}

/** How many people (host included) a gathering needs to be worth starting. */
function requiredHeadcount(kind: GatherKind, groupOnly: boolean): number {
  if (kind !== 'mirror') return KINDS[kind].min;
  return groupOnly ? 2 : 1;
}

/** Who plays and who watches/talks, by position in the list (host first). */
function roleAt(kind: GatherKind, index: number): Role {
  const info = KINDS[kind];
  if (info.match) return index < 2 ? 'player' : 'watcher';
  return kind === 'kitchen' || kind === 'talk' ? 'talker' : 'player';
}

/** The gathering record, with its own seed and rng (derived from the host's seed and the gathering id). */
function createGathering(stage: SocialStage, request: StartRequest): Gathering {
  const { kind, host, now } = request;
  const id = stage.nextGatheringId++;
  const rng = host.rng;
  return {
    id,
    kind,
    host: host.id,
    members: [],
    phase: 'gather',
    createdAt: now,
    startAt: 0,
    until: 0,
    nextAt: 0,
    step: 0,
    seed: (host.info.seed ^ Math.imul(id, SEED_MIX)) >>> 0,
    rng: mulberry32((host.info.seed ^ Math.imul(id, RNG_MIX)) >>> 0),
    program: kind === 'tv' ? pickProgram(rng, personaFor(host.info.seed)) : null,
    bet: 0,
    score: [0, 0],
    gestures: null,
    ties: 0,
    rematches: 0,
    winner: null,
    loser: null,
    pool: [],
    lastLine: null,
    lastSpeaker: null,
    pending: [],
  };
}

/** Reserves the plan's spots and seats everyone (the audience without a seat stands near the players). */
function seatMembers(stage: SocialStage, gathering: Gathering, plan: SeatPlan, everyone: Character[]): void {
  const tag = ownerTag(gathering);
  for (const spot of plan.pool) if (stage.sim.spots.reserve(spot.id, tag)) gathering.pool.push(spot.id);
  everyone.forEach((char, index) => {
    const role = roleAt(gathering.kind, index);
    const spot = plan.seats[index] ?? null;
    const member = createMember(char, role, spot);
    if (!spot && role === 'watcher') member.tile = standNear(stage, gathering, char) ?? undefined;
    gathering.members.push(member);
  });
}

/** The bet between the two players (the host and the first guest), when the game has a winner. */
function placeBet(stage: SocialStage, gathering: Gathering, [first, second]: Character[]): void {
  const wallets = stage.wallets;
  const bond = bondBetween(first.info.seed, second.info.seed);
  gathering.bet = betFor(
    gathering.kind,
    personaFor(first.info.seed),
    personaFor(second.info.seed),
    wallets.coins(first.id),
    wallets.coins(second.id),
    bond,
    gathering.rng,
  );
}

/** Starts a gathering: picks the guests, reserves the seats, sends everyone and sends the invitation. False = it did not happen. */
export function startGathering(stage: SocialStage, request: StartRequest): boolean {
  const { kind, host, now, groupOnly } = request;
  const chosen = chooseGuests(stage, request);
  if (chosen.length + 1 < requiredHeadcount(kind, groupOnly)) return false;
  const plan = planSeats(stage, kind, chosen.length + 1, host);
  if (!plan) return false;
  const gathering = createGathering(stage, request);
  const everyone = [host, ...chosen];
  seatMembers(stage, gathering, plan, everyone);
  if (KINDS[kind].match) placeBet(stage, gathering, everyone);
  stage.gatherings.add(gathering);
  for (const member of gathering.members) dispatchMember(stage, { gathering, member, char: stage.sim.chars.get(member.id)!, now });
  inviteGuests(stage, { gathering, host, guests: chosen, now });
  return true;
}
