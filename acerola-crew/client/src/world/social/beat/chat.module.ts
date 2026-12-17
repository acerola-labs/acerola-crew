// The script of the chats (pantry and two-person talks): the most sociable speaks, never twice in a row, about a topic that
// follows their traits, the time of day or work; the others laugh, gasp or answer a little later; now and then someone sips a drink.
import type { Character } from '../../sim/character.module';
import { active, type Gathering, type Member } from '../gathering/gathering.module';
import * as Lines from '../lines.module';
import { personaFor, type Persona, type TraitId } from '../persona.module';
import { between, randomOf } from '../random.util';
import type { SocialStage } from '../stage.module';

/** What the speaker talked about (the listeners react to the jokes and the gossip). */
type Topic = keyof typeof Lines.CHAT | 'time' | 'catch';

const CATCHPHRASE_DICE = 0.2;
const TIME_LINE_DICE = 0.12;
const OWN_TOPIC_CHANCE = 0.65;
const WORK_CHANCE = 0.6;
const DEFAULT_SOCIABILITY = 0.5;
const SPEAKING_MS = 1_700;
const LAUGH_MS = 1_600;
const LAUGH_REPLY_DELAY_MS = 800;
const GOSSIP_STARE_DELAY_MS = 300;
const REACTION_CHANCE = 0.45;
const REACTION_DELAY_MS = 1_100;
const SIP_CHANCE = 0.2;
const SIP_MS = 1_400;
const CHAT_END_LINGER_MS = 900;

/** Whoever speaks: not the last speaker; the more sociable, the likelier (a draw for each candidate). */
function pickSpeaker(stage: SocialStage, gathering: Gathering, members: Member[]): Member {
  const candidates = members.filter((member) => member.id !== gathering.lastSpeaker);
  let speaker = candidates[0];
  let best = -1;
  for (const member of candidates) {
    const char = stage.charOf(member);
    const score = (char ? personaFor(char.info.seed).sociability : DEFAULT_SOCIABILITY) + gathering.rng();
    if (score > best) {
      best = score;
      speaker = member;
    }
  }
  return speaker;
}

/** The topics the speaker's traits pull. */
function traitTopics(persona: Persona): (keyof typeof Lines.CHAT)[] {
  return persona.traits.map((trait: TraitId) => Lines.TRAIT_TOPICS[trait]).filter((topic): topic is keyof typeof Lines.CHAT => !!topic);
}

/** The line and its topic: the one for the day/hour, the catchphrase, one of the speaker's traits, work or small talk. */
function topicLine(stage: SocialStage, gathering: Gathering, char: Character, now: number): { line: string; topic: Topic } {
  const rng = gathering.rng;
  const persona = personaFor(char.info.seed);
  const vars = { nome: stage.otherName(gathering, char, rng), sala: stage.roomName(char, rng) };
  const dice = rng();
  if (dice < TIME_LINE_DICE) {
    const line = Lines.timeLine(new Date(now));
    if (line && line !== gathering.lastLine) return { line, topic: 'time' };
  }
  if (dice < CATCHPHRASE_DICE) return { line: persona.catchphrase, topic: 'catch' };
  const topics = traitTopics(persona);
  const topic: keyof typeof Lines.CHAT =
    topics.length && rng() < OWN_TOPIC_CHANCE ? topics[Math.floor(rng() * topics.length)] : rng() < WORK_CHANCE ? 'work' : 'generic';
  return { line: Lines.pick(Lines.CHAT[topic], rng, vars, gathering.lastLine), topic };
}

/** The beat being played. */
interface ChatBeat {
  stage: SocialStage;
  gathering: Gathering;
  now: number;
}

/** A scheduled answer from a random listener. */
function scheduleReply({ stage, gathering, now }: ChatBeat, listeners: Member[], reply: { delay: number; pool: Lines.Pool }): void {
  const char = stage.charOf(randomOf(listeners, gathering.rng));
  if (char) gathering.pending.push({ id: char.id, at: now + reply.delay, text: Lines.pick(reply.pool, gathering.rng) });
}

/** How the listeners react to what was said (jokes make them laugh, gossip makes them stare, the rest sometimes gets an answer). */
function reactToTopic(beat: ChatBeat, listeners: Member[], topic: Topic): void {
  const { stage, gathering, now } = beat;
  if (topic === 'piadas') {
    for (const member of listeners) stage.act(member, { pose: 'laugh', ms: LAUGH_MS }, now);
    return scheduleReply(beat, listeners, { delay: LAUGH_REPLY_DELAY_MS, pool: Lines.CHAT.laugh });
  }
  if (topic === 'fofoca') {
    for (const member of listeners) stage.emote(member, '👀', now + GOSSIP_STARE_DELAY_MS);
    return;
  }
  if (gathering.rng() < REACTION_CHANCE) scheduleReply(beat, listeners, { delay: REACTION_DELAY_MS, pool: Lines.CHAT.react });
}

/** One beat of a chat. */
export function beatChat(stage: SocialStage, gathering: Gathering, now: number): void {
  const rng = gathering.rng;
  const members = active(gathering);
  if (members.length < 2 || now >= gathering.until) {
    gathering.phase = 'final';
    gathering.until = now + CHAT_END_LINGER_MS;
    return;
  }
  gathering.nextAt = now + between(rng, 2_400, 4_200);
  const speaker = pickSpeaker(stage, gathering, members);
  const char = stage.charOf(speaker);
  if (!char) return;
  const { line, topic } = topicLine(stage, gathering, char, now);
  gathering.lastSpeaker = speaker.id;
  stage.act(speaker, { pose: 'talk', held: speaker.pose === 'sit' ? speaker.held : 'none', ms: SPEAKING_MS }, now);
  stage.say(char, line, now);
  const listeners = members.filter((member) => member !== speaker);
  reactToTopic({ stage, gathering, now }, listeners, topic);
  // a sip of coffee now and then
  for (const member of members) {
    if (member !== speaker && (member.held === 'coffee' || member.held === 'water') && rng() < SIP_CHANCE)
      stage.act(member, { pose: 'drink', held: member.held, ms: SIP_MS }, now);
  }
}
