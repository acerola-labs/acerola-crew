// Social life of the office: when two or more agents are idle (or have been waiting for a shell for a while) they gather in groups:
// TV, video game, arcade, ping-pong, pantry chat, talk, rock-paper-scissors for coins and the restroom mirror. This "director"
// picks the gathering and the partners by personality, takes each one to their place (steps of the queue) and runs the script
// (lines, celebrations, score, bets). The simulation calls update() every frame. The pieces live in the modules next to this one;
// this class is the door the simulation and the interface use.
import type { AgentInfo } from '../../../../shared/types.type';
import type { AgentSocial, SocialEvent } from '../api.module';
import type { Character } from '../sim/character.module';
import type { Sim } from '../sim/sim.module';
import { tr } from '../../../../shared/i18n.module';
import { announceDeparture, leaveGathering } from './gathering-exit.module';
import { endGathering, updateGatherings } from './gathering-flow.module';
import { forceGathering, hasCompany, tryInitiate } from './gathering-initiate.module';
import { canJoin, startGathering } from './gathering-start.module';
import { PROGRAM_SEED, type GatherKind, type Gathering, type Member } from './gathering.module';
import { planSeats, type SeatPlan } from './seating.module';
import { COIN_COLOR, SAVE_INTERVAL_MS, SAY_MS } from './social.config';
import { describeDoing, describeSocial } from './social-info.module';
import { SocialStage, type Floater } from './social-stage.module';
import { DELIVERY_REWARD, TURN_REWARD, type Wallets, type StorageLike } from './wallet.module';

export type { SocialEvent };
export type { Floater };
export { SHELL_SOCIAL_MIN_MS } from './social.config';

/** How long a coin icon stays over the head of whoever just earned. */
const COIN_ICON_MS = 1_400;

/** The social life of the office, the door the simulation and the interface use. */
export class Social {
  readonly gatherings: Set<Gathering>;
  readonly wallets: Wallets;
  readonly floaters: Floater[];
  readonly events: SocialEvent[];
  private readonly stage: SocialStage;
  private nextSaveAt = 0;

  constructor(sim: Sim, storage: StorageLike | null) {
    this.stage = new SocialStage(sim, storage);
    this.gatherings = this.stage.gatherings;
    this.wallets = this.stage.wallets;
    this.floaters = this.stage.floaters;
    this.events = this.stage.events;
  }

  /**
   * Can join a gathering now: idle (or waiting for a shell for SHELL_SOCIAL_MIN_MS), seated at their own desk, with nothing
   * planned. Whoever naps for being so idle can be woken up by an invitation.
   */
  canJoin(char: Character, now: number): boolean {
    return canJoin(char, now);
  }

  /** Is there anyone free for a gathering with `char`? */
  hasCompany(char: Character, now: number): boolean {
    return hasCompany(this.stage, char, now);
  }

  /**
   * `char` wants company: joins a gathering that is going on (TV, audience, chat) or starts a new one with free colleagues.
   * `groupOnly` (waiting for a shell): nothing alone.
   */
  tryInitiate(char: Character, now: number, groupOnly: boolean): boolean {
    return tryInitiate(this.stage, char, now, groupOnly);
  }

  /** An activity alone that uses the gathering script (the mirror). */
  startSolo(kind: 'mirror', char: Character, now: number): boolean {
    if (!canJoin(char, now)) return false;
    return startGathering(this.stage, { kind, host: char, candidates: [], now, groupOnly: false, wantOverride: 0 });
  }

  /** Forces a gathering (debugging). Uses `ids` (if given) as the participants. */
  force(kind: GatherKind, now: number, ids?: string[]): string[] | null {
    return forceGathering(this.stage, kind, now, ids);
  }

  /** Seats for `count` participants of a gathering of this kind (null = no free place right now). */
  plan(kind: GatherKind, count: number, char: Character): SeatPlan | null {
    return planSeats(this.stage, kind, count, char);
  }

  /** The lounge TV is busy (a program or a video game). */
  tvBusy(): boolean {
    return this.stage.tvBusy();
  }

  /** What the lounge TV shows now (null = the normal programming). */
  tvScreen(): { mode: 'show' | 'game'; seed: number } | null {
    for (const gathering of this.gatherings) {
      if (gathering.phase !== 'run' && gathering.phase !== 'final') continue;
      if (gathering.kind === 'tv') return { mode: 'show', seed: PROGRAM_SEED[gathering.program ?? 'futebol'] };
      if (gathering.kind === 'videogame') return { mode: 'game', seed: gathering.seed };
    }
    return null;
  }

  /** The arcade match in progress (the screens show the game). */
  arcadeSeed(): number | null {
    for (const gathering of this.gatherings)
      if (gathering.kind === 'arcade' && (gathering.phase === 'run' || gathering.phase === 'final')) return gathering.seed;
    return null;
  }

  /** The participant's pose while the gathering lasts. Returns true when they must leave (the gathering is over). */
  stepGather(char: Character, gathering: Gathering, now: number): boolean {
    const member = gathering.members.find((candidate) => candidate.id === char.id);
    if (!member || member.left || gathering.phase === 'ended') return true;
    member.arrived = true;
    this.poseFor(char, gathering, member, now);
    const spot = member.spot ? this.stage.sim.spots.get(member.spot) : undefined;
    const dir = member.tile?.dir ?? spot?.dir;
    if (dir) char.dir = dir;
    return false;
  }

  /** The action over the base pose, or the walking-in pose while gathering, or the base pose. */
  private poseFor(char: Character, gathering: Gathering, member: Member, now: number): void {
    if (member.actPose && now < member.actUntil) char.setPose(member.actPose, member.actHeld);
    else if (gathering.phase === 'gather') char.setPose(char.seated ? 'sit' : 'stand', member.carry);
    else char.setPose(member.pose, member.held);
  }

  /** The plan of `char` was discarded (work called, left...): leaves the gathering. */
  leave(char: Character, now: number): void {
    leaveGathering(this.stage, char, now);
  }

  /** Leaving the gathering because work called (or the shell finished): tells the others. */
  calledAway(char: Character, previousMode: string, now: number): void {
    announceDeparture(this.stage, char, previousMode, now);
  }

  /** Ends everything (the tab is back from the background). */
  reset(_now: number): void {
    for (const gathering of this.gatherings) endGathering(this.stage, gathering);
    this.gatherings.clear();
    for (const char of this.stage.sim.chars.values()) char.gathering = null;
    this.floaters.length = 0;
  }

  /** The director, once per frame. */
  update(now: number): void {
    updateGatherings(this.stage, now);
  }

  /** Low frequency: drops the ended gatherings and saves the wallets. */
  housekeeping(now: number): void {
    for (const gathering of this.gatherings) if (gathering.phase === 'ended') this.gatherings.delete(gathering);
    if (now < this.nextSaveAt) return;
    this.nextSaveAt = now + SAVE_INTERVAL_MS;
    this.wallets.save(now);
  }

  /** Snapshot: makes sure the wallet exists and pays finished tasks (with "+coin" when it is live). */
  syncAgent(char: Character, agent: AgentInfo, now: number, live: boolean): void {
    const { created } = this.wallets.ensure(agent, now);
    if (created) return;
    const paid = this.wallets.payTasks(agent, now);
    if (paid && live) this.earned(char, paid, now);
  }

  /** A user request was fulfilled (end of the main agent's turn). */
  turnDone(char: Character, now: number): void {
    const amount = this.wallets.credit(char.id, TURN_REWARD, '💬', tr('Pedido atendido'), now);
    if (amount) this.earned(char, amount, now);
  }

  /** A subagent delivered the result: its task is paid. */
  delivered(char: Character, now: number): void {
    const amount = this.wallets.credit(char.id, DELIVERY_REWARD, '📦', tr('Entregou: {0}', [char.info.title ?? tr('resultado')]), now);
    if (amount) this.earned(char, amount, now);
  }

  private earned(char: Character, amount: number, now: number): void {
    this.stage.float(char, `+🪙${amount}`, COIN_COLOR, now);
    if (!char.icon) char.setIcon('coin', COIN_ICON_MS, now);
  }

  /** "Watching TV with Rafaela and Bia": what the agent is doing in a gathering, if they are in one. */
  doing(id: string): string | null {
    return describeDoing(this.stage, id);
  }

  /** Everything the interface shows about the social life of a present agent (null if they are not in the office). */
  info(id: string): AgentSocial | null {
    return describeSocial(this.stage, id);
  }

  /** Makes a character say something (a speech bubble). */
  say(char: Character, text: string, now: number, duration = SAY_MS): void {
    this.stage.say(char, text, now, duration);
  }
}
