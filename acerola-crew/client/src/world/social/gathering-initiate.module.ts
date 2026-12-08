// A character wanting company: joins a gathering that is going on or starts a new one with free colleagues, chosen by personality;
// plus the debugging shortcut that forces a gathering. The rng is consumed in a fixed order (the candidate gatherings, the dice for
// joining, the seat probes of each kind, the kind draw), which must not change.
import { KINDS, pickKind, type GatherKind } from './gathering.module';
import { joinable, joinGathering } from './gathering-join.module';
import { candidatesFor, canJoin, startGathering } from './gathering-start.module';
import { personaFor } from './persona.module';
import { openSpotFor, planSeats } from './seating.module';
import type { SocialStage } from './social-stage.module';
import type { Character } from '../sim/character.module';

const KIND_LIST = Object.keys(KINDS) as GatherKind[];
/** Chance of joining a gathering that is going on instead of starting one. */
const JOIN_INSTEAD_CHANCE = 0.4;
/** Most guests a forced TV or pantry gathering takes (other kinds take one). */
const FORCED_BIG_GUESTS = 3;
const FORCED_SMALL_GUESTS = 1;

/** Whether `char` has someone to be with: a free colleague, or a gathering with room. */
export function hasCompany(stage: SocialStage, char: Character, now: number): boolean {
  if (candidatesFor(stage.sim, char, now).length) return true;
  return [...stage.gatherings].some((gathering) => openSpotFor(stage, gathering, char) !== undefined);
}

/** How many seats a kind needs to be probed for (host included), or null when there are not enough colleagues for it. */
function seatsToProbe(kind: GatherKind, groupOnly: boolean, candidateCount: number): number | null {
  const guestsNeeded = kind === 'mirror' ? (groupOnly ? 1 : 0) : KINDS[kind].min - 1;
  return candidateCount < guestsNeeded ? null : guestsNeeded + 1;
}

/** Which kinds could happen right now (each probe may consume the character's rng, in the order of KINDS). */
function availableKinds(
  stage: SocialStage,
  char: Character,
  candidateCount: number,
  groupOnly: boolean,
): Partial<Record<GatherKind, boolean>> {
  const available: Partial<Record<GatherKind, boolean>> = {};
  for (const kind of KIND_LIST) {
    const seats = seatsToProbe(kind, groupOnly, candidateCount);
    if (seats !== null) available[kind] = !!planSeats(stage, kind, seats, char);
  }
  return available;
}

/**
 * `char` wants company: joins a gathering that is going on (TV, audience, chat) or starts a new one with free colleagues.
 * `groupOnly` (waiting for a shell): nothing alone.
 */
export function tryInitiate(stage: SocialStage, char: Character, now: number, groupOnly: boolean): boolean {
  if (!canJoin(char, now)) return false;
  const persona = personaFor(char.info.seed);
  const open = joinable(stage, char, persona);
  if (open && char.rng() < JOIN_INSTEAD_CHANCE) return joinGathering(stage, open, char, now);
  const candidates = candidatesFor(stage.sim, char, now);
  const kind = pickKind(char.rng, persona, availableKinds(stage, char, candidates.length, groupOnly));
  if (kind && startGathering(stage, { kind, host: char, candidates, now, groupOnly })) return true;
  return open ? joinGathering(stage, open, char, now) : false;
}

/** Characters at their desks and free, in the pool of a forced gathering (the ones walking around are brought back first). */
function freeForForcing(stage: SocialStage, ids: string[] | undefined): Character[] {
  const sim = stage.sim;
  const pool = ids?.length ? ids.map((id) => sim.chars.get(id)).filter((char): char is Character => !!char) : [...sim.chars.values()];
  for (const char of pool) {
    if (char.gathering) sim.clearPlan(char);
    // debugging: gets whoever is wandering up and sits them at the desk right away
    if ((char.mode === 'idle' || char.mode === 'shell') && !char.leaving && (char.step || char.queue.length)) sim.clearPlan(char);
  }
  return pool.filter(
    (char) =>
      !char.leaving &&
      !char.gone &&
      (char.mode === 'idle' || char.mode === 'shell') &&
      char.homeSpot &&
      char.atSpot === char.homeSpot &&
      !char.step &&
      !char.queue.length,
  );
}

/** Forces a gathering (debugging). Uses `ids` (if given) as the participants. Returns the names, or null if it did not happen. */
export function forceGathering(stage: SocialStage, kind: GatherKind, now: number, ids?: string[]): string[] | null {
  const free = freeForForcing(stage, ids);
  if (!free.length) return null;
  const [host, ...rest] = free;
  const extra = kind === 'mirror' ? Math.min(1, rest.length) : Math.min(rest.length, KINDS[kind].max - 1);
  const biggest = kind === 'tv' || kind === 'kitchen' ? FORCED_BIG_GUESTS : FORCED_SMALL_GUESTS;
  const wantOverride = Math.max(KINDS[kind].min - 1, Math.min(extra, biggest));
  if (!startGathering(stage, { kind, host, candidates: rest, now, groupOnly: false, wantOverride, forced: true })) return null;
  const gathering = host.gathering;
  return gathering ? gathering.members.map((member) => stage.sim.chars.get(member.id)?.info.name ?? member.id) : null;
}
