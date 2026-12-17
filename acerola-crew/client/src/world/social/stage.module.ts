// The stage of the social life: what every script shares (the simulation, the gatherings in progress, the wallets, the floating
// texts and the event feed) and the small actions a script performs on it (say, act, emote, float, announce).
import type { HeldItem, Pose } from '../../art/api.type';
import type { SocialEvent } from '../api.module';
import type { Character } from '../sim/character.module';
import type { Sim } from '../sim/sim.module';
import { tr } from '../../../../shared/i18n.module';
import { FLOATER_MS, MAX_EVENTS, MAX_FLOATERS, PLACES, SAY_MS } from './social.config';
import type { Gathering, Member } from './gathering/gathering.module';
import { randomOf } from './random.util';
import { Wallets, type StorageLike } from './wallet.module';

/** Floating text above a head ("+coin 10"), drawn by the overlay. */
export interface Floater {
  charId: string;
  text: string;
  color: string;
  at: number;
  until: number;
}

/** A short action performed on top of a member's base pose. */
export interface Act {
  pose: Pose;
  /** What the member holds during the action (nothing by default). */
  held?: HeldItem;
  ms: number;
}

/** What an event of the feed says. */
export interface Announcement {
  icon: string;
  agentId: string;
  text: string;
}

/** How long an emoji over a head lasts. */
const EMOJI_MS = 1_300;

/** Everything the scripts of the social life share. */
export class SocialStage {
  readonly gatherings = new Set<Gathering>();
  readonly wallets: Wallets;
  readonly floaters: Floater[] = [];
  readonly events: SocialEvent[] = [];
  /** Id of the next gathering. */
  nextGatheringId = 1;
  private eventSeq = 0;

  constructor(
    readonly sim: Sim,
    storage: StorageLike | null,
  ) {
    this.wallets = new Wallets(storage);
  }

  /** The character behind a member, if still in the office. */
  charOf(member: Member | undefined): Character | undefined {
    return member ? this.sim.chars.get(member.id) : undefined;
  }

  /** Makes a character say something (a speech bubble) and remembers it as the gathering's last line. */
  say(char: Character, text: string, now: number, duration = SAY_MS): void {
    char.sayText = text;
    char.sayAt = now;
    char.sayUntil = now + duration;
    const gathering = char.gathering;
    if (gathering) gathering.lastLine = text;
  }

  /** A short action on top of the member's base pose (cheer, laugh, gesture...). */
  act(member: Member, action: Act, now: number): void {
    member.actPose = action.pose;
    member.actHeld = action.held ?? 'none';
    member.actUntil = now + action.ms;
  }

  /** An emoji over the head, unless the character is already saying something. */
  emote(member: Member, emoji: string, now: number): void {
    const char = this.charOf(member);
    if (!char || (char.sayText && now < char.sayUntil)) return;
    char.chatEmoji = emoji;
    char.chatUntil = now + EMOJI_MS;
  }

  /** A floating text over a character's head. */
  float(char: Character, text: string, color: string, now: number): void {
    if (this.floaters.length >= MAX_FLOATERS) this.floaters.shift();
    this.floaters.push({ charId: char.id, text, color, at: now, until: now + FLOATER_MS });
  }

  /** Adds an event to the feed, with the place where the gathering is. */
  announce(gathering: Gathering, announcement: Announcement, now: number): void {
    if (this.events.length >= MAX_EVENTS) this.events.shift();
    const seated = gathering.members.find((member) => member.spot);
    const area = seated?.spot ? this.sim.spots.get(seated.spot)?.areaId : undefined;
    const place = (area && (PLACES[area] ?? this.sim.rooms.get(area)?.info.name)) || tr('Escritório');
    this.events.push({
      id: `social:${gathering.id}:${++this.eventSeq}`,
      at: now,
      icon: announcement.icon,
      agentId: announcement.agentId,
      text: announcement.text,
      place,
    });
  }

  /** The lounge TV is busy (a program or a video game). */
  tvBusy(): boolean {
    for (const gathering of this.gatherings)
      if ((gathering.kind === 'tv' || gathering.kind === 'videogame') && gathering.phase !== 'ended') return true;
    return false;
  }

  /** A random colleague's name for the gossip: preferably someone from outside the gathering (one draw). */
  otherName(gathering: Gathering, speaker: Character, rng: () => number): string | undefined {
    const inside = new Set(gathering.members.map((member) => member.id));
    const everyone = [...this.sim.chars.values()].filter((other) => other !== speaker && !other.leaving);
    const outside = everyone.filter((other) => !inside.has(other.id));
    return randomOf(outside.length ? outside : everyone, rng)?.info.name;
  }

  /** A project name for the small talk: the speaker's own most of the time (draws once, twice when it picks another). */
  roomName(char: Character, rng: () => number): string | undefined {
    const own = this.sim.rooms.get(char.roomId)?.info.name;
    if (own && rng() < 0.6) return own;
    const rooms = [...this.sim.rooms.values()].filter((room) => room.listed);
    return randomOf(rooms, rng)?.info.name ?? own;
  }
}
