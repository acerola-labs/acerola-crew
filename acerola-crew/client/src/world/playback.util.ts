// Timelapse in the world: during replay the simulation runs on its own clock, sped up by a moderate
// animation factor (walking 1 h of recording in 6 s would not fit in real steps), while snapshots
// arrive on the recording clock, much faster. For the thresholds that compare the snapshot with
// "now" (nap after 10 idle min, shell wait stages, long foreground command), ages are preserved:
// the snapshot's timestamps are shifted to the world clock at the moment it is applied (rebaseSnapshot).
import type { AgentInfo, OfficeSnapshot } from '../../../shared/types.type';

const MAX_ANIM_SCALE = 16;
const ANIM_SCALE_FACTOR = 0.75;

/**
 * World animation factor for a playback speed: ~square root of the speed, between 1 and 16
 * (60x -> 6, 180x -> 10, 600x -> 16). Above that the characters would just teleport.
 */
export function animScale(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 0;
  return Math.min(MAX_ANIM_SCALE, Math.max(1, Math.round(Math.sqrt(speed) * ANIM_SCALE_FACTOR)));
}

/** Shifts one agent's world-compared timestamps (`statusSince` and shell starts) by `delta`. */
function rebaseAgent(agent: AgentInfo, delta: number): AgentInfo {
  const out = { ...agent, statusSince: agent.statusSince + delta };
  if (agent.shells) out.shells = agent.shells.map((job) => ({ ...job, startedAt: job.startedAt + delta }));
  return out;
}

/**
 * Shifts to the world clock the snapshot timestamps that the world compares with "now":
 * `statusSince` and shell starts. Activities stay as they are (the world only compares them to each other).
 */
export function rebaseSnapshot(snap: OfficeSnapshot, delta: number): OfficeSnapshot {
  if (!delta) return snap;
  return {
    ...snap,
    serverTime: snap.serverTime + delta,
    agents: snap.agents.map((agent) => rebaseAgent(agent, delta)),
  };
}
