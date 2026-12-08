// The script of the restroom mirror: one or two characters groom themselves (a duo chats, a solo one strikes a pose now and then)
// and, when the time is up, each leaves with a sparkle and a satisfied line.
import { active, type Gathering, type Member } from './gathering.module';
import * as Lines from './lines.module';
import { between } from './social-random.util';
import type { SocialStage } from './social-stage.module';

const FINISH_ICON_MS = 1_800;
const FINISH_POSE_MS = 2_000;
const FINISH_LINGER_MS = 1_600;
const LIPSTICK_LINE_CHANCE = 0.6;
const SOLO_POSE_CHANCE = 0.3;
const SOLO_NAILS_CHANCE = 0.5;

/** Time is up: everyone sparkles and says how they look. */
function finishGrooming(stage: SocialStage, gathering: Gathering, members: Member[], now: number): void {
  const rng = gathering.rng;
  for (const member of members) {
    const char = stage.charOf(member);
    if (!char) continue;
    char.setIcon('sparkle', FINISH_ICON_MS, now);
    stage.sim.pushEffect({ kind: 'sparkle', charId: char.id, at: now });
    stage.say(
      char,
      Lines.pick(member.held === 'lipstick' && rng() < LIPSTICK_LINE_CHANCE ? Lines.MIRROR.lipstick : Lines.MIRROR.solo, rng),
      now,
    );
    stage.act(member, { pose: 'stand', ms: FINISH_POSE_MS }, now);
  }
  gathering.phase = 'final';
  gathering.until = now + FINISH_LINGER_MS;
}

/** One beat of the mirror. */
export function beatMirror(stage: SocialStage, gathering: Gathering, now: number): void {
  const rng = gathering.rng;
  const members = active(gathering);
  if (!members.length) return;
  if (now >= gathering.until) return finishGrooming(stage, gathering, members, now);
  gathering.nextAt = now + between(rng, 2_600, 3_600);
  if (members.length > 1) {
    const char = stage.charOf(members[gathering.step++ % members.length]);
    if (char) stage.say(char, Lines.pick(Lines.MIRROR.duo, rng, {}, gathering.lastLine), now);
    return;
  }
  if (rng() < SOLO_POSE_CHANCE && stage.charOf(members[0])) stage.emote(members[0], rng() < SOLO_NAILS_CHANCE ? '💅' : '✨', now);
}
