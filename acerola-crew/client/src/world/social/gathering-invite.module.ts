// The invitation to a gathering: what the host says, and the "let's go!" each guest answers a little later.
import type { Character } from '../sim/character.module';
import type { GatherKind, Gathering } from './gathering.module';
import * as Lines from './lines.module';
import { bondBetween, hasTrait, personaFor } from './persona.module';
import type { SocialStage } from './social-stage.module';

/** What an invitation rule works with. */
interface InviteContext {
  gathering: Gathering;
  host: Character;
  guests: Character[];
  rng: () => number;
  vars: Lines.LineVars;
}

/** What the host says (null = nothing) and how the guests answer. */
interface Invitation {
  text: string | null;
  /** How guests answer, when not the usual way. */
  answers?: Lines.Pool;
}

type InviteRule = (context: InviteContext) => Invitation;

/** The same kind of invitation for every gathering of this kind. */
const plainInvite =
  (kind: keyof typeof Lines.INVITE): InviteRule =>
  ({ rng, vars }) => ({ text: Lines.pick(Lines.INVITE[kind], rng, vars) });

/** How guests answer a rock-paper-scissors invitation: depends on the bet and on how stingy the first guest is. */
function rpsAnswers(gathering: Gathering, first: Character | undefined): Lines.Pool {
  if (!gathering.bet) return Lines.ACCEPT_BROKE;
  return first && hasTrait(personaFor(first.info.seed), 'economia') ? Lines.ACCEPT_STINGY : Lines.ACCEPT_BET;
}

const INVITE_RULES: Readonly<Record<GatherKind, InviteRule>> = {
  tv: ({ gathering, rng, vars }) => ({
    text: Lines.pick(rng() < 0.5 ? Lines.INVITE.tv : Lines.INVITE[gathering.program ?? 'futebol'], rng, vars),
  }),
  pingpong: ({ host, guests, rng, vars }) => {
    const rival = guests[0] && bondBetween(host.info.seed, guests[0].info.seed) === 'rivalidade';
    return { text: Lines.pick(rival ? Lines.INVITE.pingpongRival : Lines.INVITE.pingpong, rng, vars) };
  },
  kitchen: ({ host, rng, vars }) => ({
    text: Lines.pick(hasTrait(personaFor(host.info.seed), 'fofoca') ? Lines.INVITE.kitchenGossip : Lines.INVITE.kitchen, rng, vars),
  }),
  rps: ({ gathering, guests, rng, vars }) => ({
    text: Lines.pick(gathering.bet ? Lines.INVITE.rps : Lines.INVITE.rpsHonor, rng, vars),
    answers: rpsAnswers(gathering, guests[0]),
  }),
  mirror: ({ guests, rng, vars }) => ({ text: guests.length ? Lines.pick(Lines.INVITE.mirror, rng, vars) : null }),
  videogame: plainInvite('videogame'),
  arcade: plainInvite('arcade'),
  talk: plainInvite('talk'),
};

/** The pool a guest answers from: sleepy if they were napping, the shell one if a command is running, otherwise the usual. */
function answerPool(stage: SocialStage, request: InviteRequest, guest: Character, usual: Lines.Pool): Lines.Pool {
  if (stage.sim.longIdle(guest, request.now)) return Lines.ACCEPT_SLEEPY;
  return guest.mode === 'shell' && request.gathering.kind !== 'rps' ? Lines.ACCEPT_SHELL : usual;
}

/** Who invites whom to which gathering. */
export interface InviteRequest {
  gathering: Gathering;
  host: Character;
  guests: Character[];
  now: number;
}

/** Delay between the invitation and the first answer, and between one answer and the next. */
const FIRST_ANSWER_DELAY_MS = 900;
const ANSWER_SPACING_MS = 650;

/** The host invites (says it) and each guest answers a little later. */
export function inviteGuests(stage: SocialStage, request: InviteRequest): void {
  const { gathering, host, guests, now } = request;
  const rng = gathering.rng;
  const vars = { nome: guests[0]?.info.name, v: gathering.bet };
  const invitation = INVITE_RULES[gathering.kind]({ gathering, host, guests, rng, vars });
  if (invitation.text) stage.say(host, invitation.text, now);
  guests.forEach((guest, index) => {
    const pool = answerPool(stage, request, guest, invitation.answers ?? Lines.ACCEPT);
    gathering.pending.push({ id: guest.id, at: now + FIRST_ANSWER_DELAY_MS + index * ANSWER_SPACING_MS, text: Lines.pick(pool, rng) });
  });
}
