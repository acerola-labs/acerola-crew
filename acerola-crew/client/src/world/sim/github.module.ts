// GitHub in the office, simulation side: the party and alarm of the rooms that arrive in the snapshot
// (RoomInfo.effect), with the server's timestamps converted to the browser clock, and the characters'
// celebration at the start of the party. The drawing (confetti, siren, red floor tint, banner and "!"
// bubble) lives in render/github-effect.ts.
import type { RoomInfo } from '../../../../shared/types.type';
import { hash32 } from '../../../../shared/hash.util';
import { inRect } from '../layout/geometry.util';
import type { Mode } from './behavior.module';
import type { Character } from './character.module';
import type { Sim } from './sim.module';

/** Active effect in a room, on the browser clock. */
export interface RoomFx {
  roomId: string;
  kind: 'party' | 'alarm';
  text: string;
  /** Responsible agent (who opened/merged; who saw the CI fail). */
  agentId?: string;
  /** Server `at`: identifies the effect (another value = new effect, the animation restarts). */
  key: number;
  /** Start of the effect on the browser clock. */
  start: number;
  /** End of the effect on the browser clock. */
  end: number;
  /** Who has already celebrated this party. */
  cheered: Set<string>;
  /** Forced by debugging (debug.roomEffect): the snapshot does not erase it. */
  sticky?: boolean;
}

/** Duration of the little jumps with arms up ('cheer': 2 frames of 260 ms). */
export const PARTY_CHEER_MS = 2_600;
/** Seat enter/exit time (same as the simulation's). */
const SEAT_MS = 180;
/** Maximum delay of each character before starting to celebrate (the room does not jump in unison). */
const CHEER_STAGGER_MS = 700;
/** A party with less time than this ahead does not start new celebrations. */
const CHEER_MIN_LEFT_MS = 3_000;
/** How long the party emoji bubble stays over a character who cannot jump. */
const CHEER_EMOJI_MS = 2_400;
/** Slack added to the reaction window after the jumps. */
const CHEER_REACT_SLACK_MS = 200;
/** Alpha below which a character is too faded to celebrate. */
const MIN_PARTY_ALPHA = 0.5;
const PARTY_EMOJI = '🎉';

/** Tile rectangle of a room. */
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Reconciles room effects with the snapshot. Pure (no DOM), testable. */
export class RoomFxState {
  readonly active = new Map<string, RoomFx>();

  /**
   * Applies the snapshot's effects. Server and browser clocks may diverge: what counts is how much has
   * elapsed and how much remains according to the server itself (`serverTime`).
   */
  sync(rooms: readonly RoomInfo[], serverTime: number, now: number): void {
    const seen = new Set<string>();
    for (const room of rooms) {
      const effect = room.effect;
      if (!effect || effect.until <= serverTime) continue;
      seen.add(room.id);
      const end = now + (effect.until - serverTime);
      const current = this.active.get(room.id);
      if (current && current.key === effect.at && current.kind === effect.kind) {
        current.end = end;
        current.text = effect.text;
        current.agentId = effect.agentId;
        continue;
      }
      const elapsed = Math.max(0, Math.min(serverTime - effect.at, effect.until - effect.at));
      this.active.set(room.id, {
        roomId: room.id,
        kind: effect.kind,
        text: effect.text,
        agentId: effect.agentId,
        key: effect.at,
        start: now - elapsed,
        end,
        cheered: new Set(),
      });
    }
    for (const [id, effect] of [...this.active]) if (!seen.has(id) && !effect.sticky) this.active.delete(id);
  }

  /** The room's visible effect right now, if any. */
  get(roomId: string, now: number): RoomFx | undefined {
    const effect = this.active.get(roomId);
    return effect && now < effect.end ? effect : undefined;
  }

  /** Who has their own room's alarm on (the "!" bubble): agent id -> effect. */
  alarmOwner(agentId: string, now: number): RoomFx | undefined {
    for (const effect of this.active.values()) if (effect.kind === 'alarm' && effect.agentId === agentId && now < effect.end) return effect;
    return undefined;
  }

  /** Forgets the expired ones and makes the room celebrate the parties in progress. */
  update(sim: Sim, now: number): void {
    for (const [id, effect] of this.active) {
      if (now >= effect.end) {
        this.active.delete(id);
        continue;
      }
      if (effect.kind === 'party' && effect.end - now >= CHEER_MIN_LEFT_MS) celebrate(sim, effect, now);
    }
  }
}

/** Deterministic delay of each character before starting to celebrate. */
export function cheerDelay(charId: string): number {
  return hash32(charId) % CHEER_STAGGER_MS;
}

/** Modes in which a character is busy with something else and skips the party. */
const NON_PARTY_MODES: readonly Mode[] = ['wait', 'leave', 'deliver'];

/** Is the character visible, present and not busy with something that excludes the party? */
function isAvailableForParty(character: Character, now: number): boolean {
  const absent = character.gone || character.leaving || character.inside || character.arriving;
  const hidden = character.alpha < MIN_PARTY_ALPHA || now < character.hiddenUntil;
  return !absent && !hidden && !NON_PARTY_MODES.includes(character.mode);
}

/** Can the character celebrate this room's party: belongs to it (or is inside), visible and available. */
function inParty(character: Character, roomId: string, rect: Rect, now: number): boolean {
  if (!isAvailableForParty(character, now)) return false;
  return character.roomId === roomId || inRect(rect, character.tx, character.ty);
}

/** Queues the arms-up jumps for a character sitting still at their home spot. */
function queueCheerJumps(character: Character, seated: boolean, homeId: string, now: number): void {
  character.reactUntil = now + PARTY_CHEER_MS + 2 * SEAT_MS + CHEER_REACT_SLACK_MS;
  if (seated) character.queue.push({ t: 'exit' });
  character.queue.push({ t: 'act', pose: 'cheer', ms: PARTY_CHEER_MS });
  if (seated) character.queue.push({ t: 'enter', spot: homeId });
}

/** Makes one character celebrate: jumps if idle at their spot, otherwise a little emoji bubble. */
function cheerOne(sim: Sim, character: Character, effect: RoomFx, now: number): void {
  const isOwner = character.id === effect.agentId;
  if (isOwner) {
    character.setIcon('star', PARTY_CHEER_MS, now);
    sim.pushEffect({ kind: 'confetti', charId: character.id, at: now });
  }
  const home = sim.spots.get(character.homeSpot);
  if (home && character.atSpot === home.id && !character.step && !character.queue.length && !character.gathering) {
    queueCheerJumps(character, !!home.seated, home.id, now);
  } else if (!isOwner) {
    character.chatEmoji = PARTY_EMOJI;
    character.chatUntil = now + CHEER_EMOJI_MS;
  }
}

/**
 * Party celebration: whoever is at their own desk (or spot) and still stands up and jumps with arms
 * raised; whoever is walking, in a gathering or busy gets a little 🎉 bubble. The responsible agent
 * also gets the star and a confetti burst. Anyone who needs you (raised hand) or is leaving is left out.
 */
export function celebrate(sim: Sim, effect: RoomFx, now: number): void {
  const room = sim.rooms.get(effect.roomId);
  if (!room || !room.present) return;
  for (const character of sim.chars.values()) {
    if (effect.cheered.has(character.id) || !inParty(character, effect.roomId, room.layout.rect, now)) continue;
    if (now - effect.start < cheerDelay(character.id)) continue;
    effect.cheered.add(character.id);
    cheerOne(sim, character, effect, now);
  }
}
